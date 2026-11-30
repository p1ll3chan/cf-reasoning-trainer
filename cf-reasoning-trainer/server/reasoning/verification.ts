import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { analysisCandidateSchema } from "../../docs/design/reasoning-contracts";
import { executeProgram, VM_VERSION } from "./evaluation/vm";
import { programSchema, type Program } from "./evaluation/contracts";
import { sha256 } from "./statement";
import { knowledgeCtes } from "./knowledge-sql";

// Trusted server code supplies the oracle/parser. Model data can only execute
// inside the bounded interpreter. Never load a harness from an uploaded module.
export type VerificationHarness = { id: string; version: string; statementHash: string; domain: string;
  parseSample: (input: string) => number[]; parseOutput: (output: string) => number;
  cases: number[][]; oracle: (input: number[]) => number };
// Phase 5A-0 training review for licensed-dataset analyses (CEO-1/11, H4). It runs
// inside the caller's transaction: the post-attempt debrief and reviewTraining
// share it. Official tests replace the bounded-VM evidence and the proof review;
// concepts are written here together with the review row. A reject is its own
// method and leaves the machine-verified tier intact.
export const debriefDecision = z.discriminatedUnion("decision", [
  z.object({ decision: z.literal("accept"), reviewerRef: z.string().min(1).max(128), rationale: z.string().trim().min(20).max(10000),
    concepts: z.array(z.object({ conceptId: z.string().min(1).max(128), weight: z.number().int().min(1).max(100), evidenceLocalId: z.string().min(1).max(128) }).strict()).min(1).max(12) }).strict(),
  z.object({ decision: z.literal("reject"), reviewerRef: z.string().min(1).max(128), rationale: z.string().trim().min(20).max(10000) }).strict(),
]);
export type DebriefDecision = z.infer<typeof debriefDecision>;
/** A decision the reviewer can fix (bad concepts, wrong evidence): reported as 400, never a server fault. */
export class DebriefInvalid extends Error {}
type ConceptChoice = { conceptId: string; weight: number; evidenceLocalId: string };
/** One rule for the operator review and the private debrief: active concepts, matching evidence, 1-2 primary discoveries. */
export async function checkDebriefConcepts(client: PoolClient, analysisId: string, candidate: unknown, choices: ConceptChoice[]) {
  const parsed = analysisCandidateSchema.parse(candidate);
  if ([parsed.discoveryDifficulty, parsed.proofDifficulty, parsed.implementationDifficulty, parsed.trainingPurposes].some(x => x.status !== "present")) throw new DebriefInvalid("Training classification incomplete");
  const ids = choices.map(c => c.conceptId);
  if (new Set(ids).size !== ids.length) throw new DebriefInvalid("Each concept can be chosen once");
  const { rows: concepts } = await client.query("select id,facet,status from reasoning_concepts where id=any($1::text[])", [ids]);
  const { rows: discoveries } = await client.query("select local_id,kind from mathematical_discoveries where analysis_id=$1", [analysisId]);
  for (const choice of choices) {
    const concept = concepts.find(c => c.id === choice.conceptId);
    const evidence = discoveries.find(d => d.local_id === choice.evidenceLocalId);
    if (!concept || concept.status !== "active") throw new DebriefInvalid("Choose active concepts only");
    if (!evidence) throw new DebriefInvalid("Discovery reference missing");
    if ((concept.facet === "discovery-obstacle" && evidence.kind !== "bottleneck") || (concept.facet === "primary-discovery" && !["core", "observation"].includes(evidence.kind))) throw new DebriefInvalid("Concept must reference the appropriate discovery evidence");
  }
  const primary = concepts.filter(c => c.facet === "primary-discovery").length;
  if (primary < 1 || primary > 2) throw new DebriefInvalid("Choose one or two primary discoveries");
}
// Operator-only (script/reasoning.ts training-review): moves the shared tier. The trainee's
// post-attempt debrief records a private decision instead (server/training/debrief.ts).
export async function recordDatasetTrainingReview(client: PoolClient, analysisId: string, raw: unknown) {
  const review = debriefDecision.parse(raw);
  await client.query("select id from reasoning_analysis_versions where id=$1 for update", [analysisId]);
  const { rows: [v] } = await client.query(`with ${knowledgeCtes()} select * from current_versions where id=$1 and test_verified`, [analysisId]);
  if (!v || v.source_kind !== "licensed-dataset") throw new Error("Current machine-verified dataset analysis required");
  if (review.decision === "reject") {
    await client.query(`insert into reasoning_verification_results(analysis_id,method,outcome,scope,evidence,actor_ref) values($1,'human-training-reject','fail',$2,$3,$4)`,
      [analysisId, "Operator training review rejected the analysis for training", { analysisHash: v.candidate_hash, reason: review.rationale }, review.reviewerRef]);
    return { analysisId, status: "test-verified" as const };
  }
  await checkDebriefConcepts(client, analysisId, v.candidate, review.concepts);
  await client.query("delete from problem_concept_relationships where analysis_id=$1", [analysisId]);
  for (const choice of review.concepts) await client.query(`insert into problem_concept_relationships(problem_key,concept_id,analysis_id,evidence_local_id,reviewer_ref,weight) values($1,$2,$3,$4,$5,$6)`,
    [v.problem_key, choice.conceptId, analysisId, choice.evidenceLocalId, review.reviewerRef, choice.weight]);
  const { rows: [{ snapshot }] } = await client.query(`select jsonb_agg(jsonb_build_object('concept_id',pc.concept_id,'weight',pc.weight,'facet',rc.facet,'status',rc.status) order by pc.concept_id) as snapshot
    from problem_concept_relationships pc join reasoning_concepts rc on rc.id=pc.concept_id where pc.analysis_id=$1`, [analysisId]);
  await client.query(`insert into reasoning_verification_results(analysis_id,method,outcome,scope,evidence,actor_ref) values($1,'human-training-review','pass',$2,$3,$4)`,
    [analysisId, "Operator training review: concepts and training use accepted; official tests replace execution evidence", { rationale: review.rationale, analysisHash: v.candidate_hash, concepts: snapshot }, review.reviewerRef]);
  return { analysisId, status: "training-ready" as const };
}

export function createVerificationService(pool: Pool) {
  async function execute(analysisId: string, raw: Program, harness: VerificationHarness, reviewerRef: string) {
    const program = programSchema.parse(raw);
    if (!reviewerRef || !harness.id || !harness.version || !harness.domain || !harness.cases.length || harness.cases.length > 1000) throw new Error("Bounded reviewed harness required");
    const client = await pool.connect();
    try {
      await client.query("begin");
      const { rows: [v] } = await client.query(`select v.*,s.content_hash,s.content,s.revoked_at from reasoning_analysis_versions v join problem_statements s on s.id=v.statement_id where v.id=$1 for update of v`, [analysisId]);
      if (!v || v.revoked_at || v.content_hash !== harness.statementHash) throw new Error("Harness source mismatch");
      const common = { analysisHash: v.candidate_hash, statementHash: v.content_hash, programHash: sha256(JSON.stringify(program)), program, vmVersion: VM_VERSION,
        harnessId: harness.id, harnessVersion: harness.version, domain: harness.domain, reviewedBy: reviewerRef };
      const results = [];
      for (const method of ["sample-execution", "differential-execution"] as const) {
        const cases = method === "sample-execution" ? v.content.examples.map((e: { input: string; output: string }) => ({ input: harness.parseSample(e.input), expected: harness.parseOutput(e.output) }))
          : harness.cases.map(input => ({ input, expected: harness.oracle([...input]) }));
        let counterexample: unknown = null, executed = 0;
        if (!cases.length) throw new Error("Empty verification suite");
        for (const c of cases) {
          if (!Number.isSafeInteger(c.expected)) throw new Error("Invalid oracle result");
          executed++;
          try { const actual = executeProgram(program, c.input); if (actual !== c.expected) { counterexample = { ...c, actual }; break; } }
          catch { counterexample = { ...c, error: "bounded_execution_failed" }; break; }
        }
        const outcome = counterexample ? "fail" : "pass";
        await client.query(`insert into reasoning_verification_results(analysis_id,method,outcome,scope,evidence,actor_ref) values($1,$2,$3,$4,$5,$6)`,
          [analysisId, method, outcome, `Executed bounded checks over ${harness.domain}; not a universal proof`, { ...common, executed, planned: cases.length, casesHash: sha256(JSON.stringify(cases)), counterexample }, reviewerRef]);
        results.push({ method, outcome, executed });
      }
      if (results.some(r => r.outcome === "fail")) await client.query("update reasoning_analysis_versions set status='disputed' where id=$1", [analysisId]);
      await client.query("commit"); return results;
    } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
  }
  async function reviewTraining(analysisId: string, raw: unknown) {
    const { rows: [kind] } = await pool.query("select s.source_kind from reasoning_analysis_versions v join problem_statements s on s.id=v.statement_id where v.id=$1", [analysisId]);
    if (kind?.source_kind === "licensed-dataset") {
      const client = await pool.connect();
      try { await client.query("begin"); const result = await recordDatasetTrainingReview(client, analysisId, raw); await client.query("commit"); return result; }
      catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
    }
    const review = z.object({ reviewerRef: z.string().min(1).max(200), rationale: z.string().min(20).max(10000),
      programMatchesProof: z.literal(true), conceptsAccepted: z.literal(true), trainingAccepted: z.literal(true) }).strict().parse(raw);
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("select id from reasoning_analysis_versions where id=$1 for update", [analysisId]);
      const { rows: [v] } = await client.query(`with ${knowledgeCtes(true)} select * from current_versions where id=$1 and proof_reviewed`, [analysisId]);
      if (!v) throw new Error("Current proof-reviewed analysis required");
      const candidate = analysisCandidateSchema.parse(v.candidate);
      if ([candidate.discoveryDifficulty, candidate.proofDifficulty, candidate.implementationDifficulty, candidate.trainingPurposes].some(x => x.status !== "present") || candidate.uncertainties.length) throw new Error("Training classification incomplete");
      const { rows: evidence } = await client.query("select * from reasoning_verification_results where analysis_id=$1", [analysisId]);
      if (evidence.some(e => e.outcome === "fail" || (e.method === "human-proof-review" && e.actor_ref === review.reviewerRef))) throw new Error("Independent review without contradictory evidence required");
      const samples = evidence.filter(e => e.method === "sample-execution" && e.outcome === "pass" && e.evidence.analysisHash === v.candidate_hash);
      if (!samples.some(s => evidence.some(e => e.method === "differential-execution" && e.outcome === "pass" && e.evidence.analysisHash === v.candidate_hash && e.evidence.programHash === s.evidence.programHash))) throw new Error("Matching executed sample and differential evidence required");
      const { rows: concepts } = await client.query(`select pc.concept_id,pc.weight,rc.facet,rc.status from problem_concept_relationships pc join reasoning_concepts rc on rc.id=pc.concept_id where pc.analysis_id=$1 order by pc.concept_id`, [analysisId]);
      if (!concepts.some(c => c.facet === "primary-discovery") || concepts.some(c => c.status !== "active")) throw new Error("Reviewed active primary discovery required");
      await client.query(`insert into reasoning_verification_results(analysis_id,method,outcome,scope,evidence,actor_ref) values($1,'human-training-review','pass',$2,$3,$4)`,
        [analysisId, "Independent educational and implementation/proof correspondence review", { ...review, analysisHash: v.candidate_hash, concepts }, review.reviewerRef]);
      await client.query("commit"); return { analysisId, status: "training-ready" };
    } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
  }
  return { execute, reviewTraining };
}
