// Phase 5A-0 post-attempt debrief (CEO-1, CEO-5, CEO-11). The only place, other
// than server/reasoning/evaluation/, that reads the quarantined editorials. It
// opens only for the assignment's owner and only after the attempt is final
// (status completed: solved or given up), so nobody sees an analysis or an
// editorial before trying the problem. Nothing here feeds analysis prompts.
import type { Pool, PoolClient } from "pg";
import { HttpError } from "../http";
import { knowledgeCtes } from "../reasoning/knowledge-sql";
import { z } from "zod";
import { checkDebriefConcepts, DebriefInvalid } from "../reasoning/verification";

// The trainee's decision is private to their account (review 2026-11-30, D3): it never moves
// the shared tier or concept mapping. It must name the exact analysis the GET showed.
const named = { analysisId: z.string().uuid(), candidateHash: z.string().min(1).max(64), rationale: z.string().trim().min(20).max(10000) };
const decisionBody = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("accept"), ...named,
    concepts: z.array(z.object({ conceptId: z.string().min(1).max(128), weight: z.number().int().min(1).max(100), evidenceLocalId: z.string().min(1).max(128) }).strict()).min(1).max(12) }).strict(),
  z.object({ decision: z.literal("reject"), ...named }).strict(),
]);

type Queryable = Pool | PoolClient;
async function finalAssignment(db: Queryable, userId: number, assignmentId: number, lock = false) {
  const { rows: [row] } = await db.query(`select id,problem_key,status,outcome,independent,hint_used,editorial_used from training_assignments
    where id=$1 and user_id=$2 ${lock ? "for share" : ""}`, [assignmentId, userId]);
  if (!row) throw new HttpError(404, "Assignment not found");
  if (row.status !== "completed") throw new HttpError(409, "The debrief opens after you finish or give up on this problem");
  return row as { id: number; problem_key: string; status: string; outcome: string; independent: boolean | null; hint_used: boolean; editorial_used: boolean };
}
async function verifiedAnalysis(db: Queryable, problemKey: string) {
  const { rows: [analysis] } = await db.query(`with ${knowledgeCtes()} select id,candidate,candidate_hash,training_ready,created_at from current_versions
    where problem_key=$1 and test_verified order by created_at desc,id desc limit 1`, [problemKey]);
  return analysis as { id: string; candidate: unknown; candidate_hash: string; training_ready: boolean; created_at: Date } | undefined;
}

export function createDebriefService(pool: Pool) {
  async function get(userId: number, assignmentId: number) {
    const assignment = await finalAssignment(pool, userId, assignmentId);
    const analysis = await verifiedAnalysis(pool, assignment.problem_key);
    if (!analysis) throw new HttpError(404, "No machine-verified analysis exists for this problem yet");
    const [tests, solution, editorial, concepts, discoveries, mapping, decision] = await Promise.all([
      pool.query(`select evidence,created_at from reasoning_verification_results where analysis_id=$1 and method='official-tests' and outcome='pass'
        and evidence->>'analysisHash'=$2 order by created_at desc limit 1`, [analysis.id, analysis.candidate_hash]),
      pool.query("select language,source,solution_hash from reasoning_solutions where analysis_id=$1 and candidate_hash=$2", [analysis.id, analysis.candidate_hash]),
      pool.query("select editorial,tags,dataset_ref from problem_editorials where problem_key=$1", [assignment.problem_key]),
      pool.query("select id,facet,label,definition from reasoning_concepts where status='active' order by facet,label"),
      pool.query("select local_id,kind,proposition from mathematical_discoveries where analysis_id=$1 order by kind,local_id", [analysis.id]),
      pool.query("select concept_id,weight,evidence_local_id from problem_concept_relationships where analysis_id=$1 order by concept_id", [analysis.id]),
      pool.query(`select decision,rationale,concepts,created_at from training_debrief_decisions
        where user_id=$1 and analysis_id=$2 and analysis_hash=$3 order by created_at desc,id desc limit 1`, [userId, analysis.id, analysis.candidate_hash]),
    ]);
    const evidence = tests.rows[0]?.evidence;
    const last = decision.rows[0];
    return {
      assignment: { id: assignment.id, problemKey: assignment.problem_key, outcome: assignment.outcome, independent: assignment.independent },
      analysis: { id: analysis.id, candidateHash: analysis.candidate_hash, trust: analysis.training_ready ? "training-ready" : "test-verified", label: analysis.training_ready ? "Training-ready" : "Machine-verified",
        candidate: analysis.candidate, analyzedAt: analysis.created_at.toISOString() },
      officialTests: evidence ? { datasetRef: evidence.datasetRef, testCount: evidence.testCount, passed: evidence.passed, runnerVersion: evidence.runnerVersion,
        timeLimitMs: evidence.timeLimitMs, memoryLimitMb: evidence.memoryLimitMb, judgedAt: tests.rows[0].created_at.toISOString() } : null,
      solution: solution.rows[0] ? { language: solution.rows[0].language, source: solution.rows[0].source, solutionHash: solution.rows[0].solution_hash } : null,
      editorial: editorial.rows[0] ? { text: editorial.rows[0].editorial, tags: editorial.rows[0].tags ?? [], source: `open-r1/codeforces@${editorial.rows[0].dataset_ref}` } : null,
      concepts: concepts.rows, discoveries: discoveries.rows.map(d => ({ localId: d.local_id, kind: d.kind, proposition: d.proposition })),
      // The shared mapping is the operator's, shown read-only; `choices` are this account's own.
      mapping: mapping.rows.map(m => ({ conceptId: m.concept_id, weight: m.weight, evidenceLocalId: m.evidence_local_id })),
      choices: (last?.concepts ?? []) as Array<{ conceptId: string; weight: number; evidenceLocalId: string }>,
      decision: last ? { decision: last.decision as "accept" | "reject", note: last.rationale, at: last.created_at.toISOString() } : null,
    };
  }
  async function decide(userId: number, assignmentId: number, raw: unknown) {
    const body = decisionBody.safeParse(raw);
    if (!body.success) throw new HttpError(400, body.error.issues[0]?.message ?? "Invalid debrief");
    const client = await pool.connect();
    try {
      await client.query("begin");
      const assignment = await finalAssignment(client, userId, assignmentId, true);
      const analysis = await verifiedAnalysis(client, assignment.problem_key);
      if (!analysis) throw new HttpError(404, "No machine-verified analysis exists for this problem yet");
      if (analysis.id !== body.data.analysisId || analysis.candidate_hash !== body.data.candidateHash)
        throw new HttpError(409, "The analysis changed since you opened the debrief; reopen it and decide again");
      const concepts = body.data.decision === "accept" ? body.data.concepts : [];
      if (body.data.decision === "accept") await checkDebriefConcepts(client, analysis.id, analysis.candidate, concepts).catch(error => {
        throw error instanceof DebriefInvalid ? new HttpError(400, error.message) : error;
      });
      await client.query(`insert into training_debrief_decisions(user_id,analysis_id,analysis_hash,decision,rationale,concepts) values($1,$2,$3,$4,$5,$6)`,
        [userId, analysis.id, analysis.candidate_hash, body.data.decision, body.data.rationale, JSON.stringify(concepts)]);
      await client.query("commit");
      return { analysisId: analysis.id, decision: body.data.decision, status: "recorded" as const };
    } catch (error) { await client.query("rollback").catch(() => {}); throw error; } finally { client.release(); }
  }
  return { get, decide };
}
