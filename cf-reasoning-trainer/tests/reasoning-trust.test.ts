import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Config } from "../server/config";
import { knowledgeCtes } from "../server/reasoning/knowledge-sql";
import { importDataset, type DatasetRow } from "../server/reasoning/dataset";
import { createReasoningService } from "../server/reasoning/service";
import { createBackfillService } from "../server/reasoning/backfill";
import { createCoverageService } from "../server/reasoning/coverage";
import { createKnowledgeService } from "../server/reasoning/knowledge";
import { candidate, scriptedModel } from "./reasoning-fixtures";
import { Browser, testApi, testDatabase } from "./helpers";

// E2 characterization table for the trust predicate. Every source kind ×
// sharing/revocation × job mode × evidence level, read through knowledgeCtes()
// in both retrieval modes. Rows for operator-approved and synthetic-fixture
// pin the Phase 4 behavior and must never change; licensed-dataset rows record
// the Phase 4.5 rule (analyzable, never displayable, no proof or training tier).
type Kind = "operator-approved" | "synthetic-fixture" | "licensed-dataset";
type Variant = "shareable" | "not-shareable" | "revoked";
type Evidence = "none" | "proof" | "training" | "machine" | "debrief" | "rejected";
type Row = { kind: Kind; variant: Variant; mode: "mock" | "live"; evidence: Evidence };
type Result = { analyzable: boolean; current: boolean; proofReviewed: boolean; testVerified: boolean; trainingReady: boolean };

function expected(row: Row, includeSynthetic: boolean): Result {
  const accepted = row.kind === "operator-approved" || row.kind === "licensed-dataset" || (includeSynthetic && row.kind === "synthetic-fixture");
  const permission = row.kind === "licensed-dataset" ? row.variant !== "revoked" : row.variant === "shareable";
  const analyzable = accepted && permission;
  const current = analyzable && (row.mode === "live" || (includeSynthetic && row.kind === "synthetic-fixture"));
  // Phase 4 tiers stay limited to shareable statements; reviewProof enforces the same.
  const tiered = current && row.kind !== "licensed-dataset";
  // Phase 5A-0 tiers exist only for licensed-dataset rows, from official tests and the debrief.
  const dataset = current && row.kind === "licensed-dataset";
  return { analyzable, current, proofReviewed: tiered && ["proof", "training"].includes(row.evidence),
    testVerified: dataset && ["machine", "debrief", "rejected"].includes(row.evidence),
    trainingReady: (tiered && row.evidence === "training") || (dataset && row.evidence === "debrief") };
}

const rows: Row[] = [];
for (const kind of ["operator-approved", "synthetic-fixture", "licensed-dataset"] as const)
  for (const variant of ["shareable", "not-shareable", "revoked"] as const)
    for (const mode of ["mock", "live"] as const)
      for (const evidence of ["none", "proof", "training", "machine", "debrief", "rejected"] as const) rows.push({ kind, variant, mode, evidence });

test("E2: trust predicate characterization table across source kinds, tiers and retrieval modes", async () => {
  const fixture = await testDatabase(); const { pool } = fixture.database;
  try {
    await pool.query(`insert into reasoning_concepts(id,facet,label,definition,taxonomy_version,status,reviewer_ref)
      values('trust.discovery','primary-discovery','Trust fixture','Synthetic concept','fixture','active','fixture')`);
    const keys = new Map<string, Row>();
    for (const [i, row] of rows.entries()) {
      const key = `c:8800:T${i}`; keys.set(key, row);
      await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset) values($1,8800,$2,'Trust fixture','PROGRAMMING',1500,true)`, [key, `T${i}`]);
      const { rows: [s] } = await pool.query(`insert into problem_statements(problem_key,scope,locale,source_kind,source_ref,grant_ref,attribution,
          processing_allowed,sharing_allowed,content_hash,content,approved_at,revoked_at)
        values($1,'shared','en',$2,'fixture','simulated-test-grant','Synthetic fixture',true,$3,$4,'{}',now(),$5) returning id`,
        [key, row.kind, row.variant !== "not-shareable" && row.kind !== "licensed-dataset", randomUUID().replaceAll("-", ""), row.variant === "revoked" ? new Date() : null]);
      const { rows: [j] } = await pool.query(`insert into analysis_jobs(statement_id,analysis_key,status,mode,tier,model_id,prompt_version,prompt_hash,schema_version,max_attempts)
        values($1,$2,'completed',$3,'standard','mock','fixture','fixture','fixture',2) returning id`, [s.id, randomUUID().replaceAll("-", ""), row.mode]);
      const hash = randomUUID().replaceAll("-", "");
      const { rows: [v] } = await pool.query(`insert into reasoning_analysis_versions(job_id,statement_id,problem_key,candidate_hash,candidate,status,uncertainty)
        values($1,$2,$3,$4,$5,$6,'[]') returning id`, [j.id, s.id, key, hash, candidate(), ["proof", "training"].includes(row.evidence) ? "proof-reviewed" : "unreviewed"]);
      const add = (method: string, evidence: object = {}, outcome = "pass") => pool.query(`insert into reasoning_verification_results(analysis_id,method,outcome,scope,evidence,actor_ref,created_at)
        values($1,$2,$3,'Trust fixture',$4,'fixture',clock_timestamp())`, [v.id, method, outcome, evidence]);
      const reviewConcepts = () => pool.query(`insert into reasoning_verification_results(analysis_id,method,outcome,scope,evidence,actor_ref,created_at)
        select $1,'human-training-review','pass','Trust fixture',jsonb_build_object('analysisHash',$2::text,'concepts',
          (select jsonb_agg(jsonb_build_object('concept_id',pc.concept_id,'weight',pc.weight,'facet',rc.facet,'status',rc.status) order by pc.concept_id)
           from problem_concept_relationships pc join reasoning_concepts rc on rc.id=pc.concept_id where pc.analysis_id=$1)),'fixture',clock_timestamp()`, [v.id, hash]);
      if (row.evidence === "none") continue;
      if (["machine", "debrief", "rejected"].includes(row.evidence)) {
        // Official-test evidence is bound to the problem's current, judgeable test set (review 2026-11-30).
        const testsHash = randomUUID().replaceAll("-", "");
        await pool.query(`insert into dataset_problems(problem_key,dataset_ref,dataset_id,split,checker_required,official_tests_complete,statement_id)
          values($1,'fixture','fixture','train',false,true,$2)`, [key, s.id]);
        await pool.query(`insert into problem_test_sets(problem_key,dataset_ref,source,complete,test_count,total_bytes,tests_hash,tests,is_current)
          values($1,'fixture','official',true,1,2,$2,'[{"input":"1","output":"1"}]',true)`, [key, testsHash]);
        await add("independent-critique", {}, "inconclusive"); await add("official-tests", { analysisHash: hash, testsHash });
        if (row.evidence === "machine") continue;
        await pool.query(`insert into problem_concept_relationships(problem_key,concept_id,analysis_id,evidence_local_id,reviewer_ref,weight) values($1,'trust.discovery',$2,'o1','fixture',80)`, [key, v.id]);
        await reviewConcepts();
        if (row.evidence === "rejected") await add("human-training-reject", { analysisHash: hash, reason: "Fixture reject" }, "fail");
        continue;
      }
      for (const method of ["sample", "independent-critique", "human-proof-review"]) await add(method);
      if (row.evidence !== "training") continue;
      await pool.query(`insert into problem_concept_relationships(problem_key,concept_id,analysis_id,evidence_local_id,reviewer_ref,weight) values($1,'trust.discovery',$2,'o1','fixture',80)`, [key, v.id]);
      await add("sample-execution", { analysisHash: hash }); await add("differential-execution", { analysisHash: hash });
      await reviewConcepts();
    }
    for (const includeSynthetic of [false, true]) {
      const { rows: actual } = await pool.query(`with ${knowledgeCtes(includeSynthetic)}
        select p.key, exists(select 1 from permitted s where s.problem_key=p.key) as analyzable, v.id is not null as current,
          coalesce(v.proof_reviewed,false) as proof_reviewed, coalesce(v.test_verified,false) as test_verified, coalesce(v.training_ready,false) as training_ready
        from cf_problems p left join current_versions v on v.problem_key=p.key where p.contest_id=8800 order by p.key`);
      assert.equal(actual.length, rows.length);
      for (const r of actual) {
        const row = keys.get(r.key)!;
        assert.deepEqual({ analyzable: r.analyzable, current: r.current, proofReviewed: r.proof_reviewed, testVerified: r.test_verified, trainingReady: r.training_ready },
          expected(row, includeSynthetic), `${row.kind}/${row.variant}/${row.mode}/${row.evidence} includeSynthetic=${includeSynthetic}`);
      }
    }
  } finally { await fixture.close(); }
});

const REF = "fbe3f6e903ee854eec2e69e9d96d0306cde59baf";
const SECRET_TEXT = "Dataset-only statement text: add two integers a and b.";
function datasetRow(contest: number, index: string): DatasetRow {
  return { id: `${contest}/${index}`, contest_id: String(contest), index, aliases: [], title: `P ${contest}${index}`,
    description: SECRET_TEXT, input_format: "One line contains a and b ($1 \\le a, b \\le 10^9$).", output_format: "Print a+b.",
    note: null, examples: [{ input: "3 4\n", output: "7\n" }], time_limit: 1, memory_limit: 256, editorial: "Quarantined editorial.", tags: ["math"],
    official_tests: [{ input: "3 4\n", output: "7\n" }], official_tests_complete: true, input_mode: "stdio", generated_checker: null,
    generated_tests: 0, split: "train" };
}

test("licensed-dataset statements are analyzable, never displayed, and vanish when revoked", async () => {
  const fixture = await testDatabase(); const { db, pool } = fixture.database;
  const key = "c:7100:A";
  try {
    await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset) values($1,7100,'A','Dataset fixture','PROGRAMMING',1500,true)`, [key]);
    const report = await importDataset(db, () => [JSON.stringify(datasetRow(7100, "A"))], REF);
    assert.equal(report.statementsInserted, 1);

    const coverage = createCoverageService(pool);
    const summary = await coverage.summary();
    assert.deepEqual([summary.authorizedStatements, summary.datasetMatched, summary.datasetStatements, summary.testsComplete, summary.checkerRequired, summary.stages.ready],
      [1, 1, 1, 1, 0, 1]);
    assert.equal(summary.byRating.find(b => b.rating === 1500)?.testsComplete, 1);

    const config: Config = { ...fixture.config, AI_ENABLED: "true", AI_DRY_RUN: "false", AI_PROVIDER: "openai", AI_SPEND_LIMIT_USD: 10,
      AI_PAID_APPROVAL_ID: "simulated-human-approval", AI_APPROVED_PROBLEM_KEYS: key, OPENAI_STANDARD_MODEL: "simulated-standard",
      OPENAI_STRONG_MODEL: "simulated-strong", OPENAI_STANDARD_INPUT_USD_PER_M: 1, OPENAI_STANDARD_OUTPUT_USD_PER_M: 1,
      OPENAI_STRONG_INPUT_USD_PER_M: 1, OPENAI_STRONG_OUTPUT_USD_PER_M: 1 };
    const scripted = scriptedModel(); const inputs: string[] = [];
    const live = createReasoningService(db, pool, config, { mode: "live", available: async () => true, async generate(call) {
      inputs.push(call.input); return { ...await scripted.model.generate(call), inputTokens: 10, outputTokens: 10 };
    } });
    const backfill = createBackfillService(pool, config, live);
    assert.deepEqual((await backfill.plan("live")).items.map(i => i.key), [key]);
    assert.deepEqual((await backfill.plan("mock")).items.map(i => i.key), [key]);

    // A live job (mock adapter, no network) enqueues and runs on the dataset statement.
    const queued = await live.enqueue(key);
    assert.ok(queued.jobId);
    assert.equal((await live.runOne(queued.jobId))?.status, "completed");
    assert.ok(inputs[0].includes(SECRET_TEXT), "the statement is analysis input");
    assert.equal(inputs.some(i => i.includes("Quarantined editorial") || i.includes("\"math\"")), false, "editorials and tags never reach the model");
    const { rows: [version] } = await pool.query(`with ${knowledgeCtes()} select id,proof_reviewed,training_ready from current_versions where problem_key=$1`, [key]);
    assert.deepEqual([version.proof_reviewed, version.training_ready], [false, false]);
    await assert.rejects(live.reviewProof(version.id, { reviewerRef: "fixture-proof-author", proofAccepted: true, bottlenecksAccepted: true,
      rationale: "Proof review is limited to shareable statements in this phase." }), /shared-source permission/);
    assert.equal((await createKnowledgeService(pool).search({ trust: "proof-reviewed" })).items.length, 0);

    const api = await testApi(fixture.config, fixture.database);
    try {
      const browser = new Browser(api.base, fixture.config.APP_ORIGIN);
      await browser.register();
      for (const route of ["/api/reasoning/coverage", `/api/reasoning/problems/${key}`, "/api/reasoning/concepts/discovery.identity/problems"]) {
        const response = await browser.request("GET", route);
        assert.ok([200, 404].includes(response.status), route);
        assert.equal(response.text.includes("add two integers"), false, `${route} never returns dataset statement text`);
      }
    } finally { await api.close(); }

    await pool.query("update problem_statements set revoked_at=now() where problem_key=$1", [key]);
    const revoked = await coverage.summary();
    assert.deepEqual([revoked.authorizedStatements, revoked.datasetStatements, revoked.stages.awaitingStatement], [0, 0, 1]);
    assert.equal((await backfill.plan("live")).items.length, 0);
    assert.equal((await live.enqueue(key, { revision: "after-revocation" })).status, "missing_statement");
    const { rows: gone } = await pool.query(`with ${knowledgeCtes()} select id from current_versions where problem_key=$1`, [key]);
    assert.equal(gone.length, 0);
  } finally { await fixture.close(); }
});
