import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Config } from "../server/config";
import { importDataset, type DatasetRow } from "../server/reasoning/dataset";
import { knowledgeCtes } from "../server/reasoning/knowledge-sql";
import { createKnowledgeService } from "../server/reasoning/knowledge";
import { createReasoningService } from "../server/reasoning/service";
import { createBackfillService } from "../server/reasoning/backfill";
import { createVerificationService } from "../server/reasoning/verification";
import { recommendDay, VERIFIED_ANALYSIS_BONUS, type Candidate } from "../server/training/planner";
import { selectLookahead } from "../server/training/lookahead";
import type { ModelAdapter } from "../server/reasoning/model";
import { scriptedModel, SUM_SOLUTION } from "./reasoning-fixtures";
import { Browser, testApi, testDatabase } from "./helpers";

const REF = "fbe3f6e903ee854eec2e69e9d96d0306cde59baf";
const EDITORIAL = "Quarantined editorial: just add the two numbers.";
function row(contest: number, index: string, extra: Partial<DatasetRow> = {}): DatasetRow {
  return { id: `${contest}/${index}`, contest_id: String(contest), index, aliases: [], title: `Sum ${contest}${index}`,
    description: "Given two integers a and b, print their sum.", input_format: "One line contains a and b ($1 \\le a, b \\le 10^9$).",
    output_format: "Print a+b.", note: null, examples: [{ input: "3 4\n", output: "7\n" }], time_limit: 1, memory_limit: 256,
    editorial: EDITORIAL, tags: ["math", "implementation"], official_tests: [{ input: "3 4\n", output: "7\n" }, { input: "1000000000 1000000000\n", output: "2000000000\n" }],
    official_tests_complete: true, input_mode: "stdio", generated_checker: null, generated_tests: 0, split: "train", ...extra };
}
function liveConfig(base: Config, keys: string[]): Config {
  return { ...base, AI_ENABLED: "true", AI_DRY_RUN: "false", AI_PROVIDER: "openai", AI_SPEND_LIMIT_USD: 10, AI_PAID_APPROVAL_ID: "simulated-human-approval",
    AI_APPROVED_PROBLEM_KEYS: keys.join(","), OPENAI_STANDARD_MODEL: "simulated-standard", OPENAI_STRONG_MODEL: "simulated-strong",
    OPENAI_STANDARD_INPUT_USD_PER_M: 1, OPENAI_STANDARD_OUTPUT_USD_PER_M: 1, OPENAI_STRONG_INPUT_USD_PER_M: 1, OPENAI_STRONG_OUTPUT_USD_PER_M: 1 };
}
// A live-mode adapter backed by the scripted fixture: no network, but the job takes the live path.
function liveScripted(options: Parameters<typeof scriptedModel>[0] = {}) {
  const scripted = scriptedModel(options); const roles: string[] = []; const inputs: string[] = [];
  const model: ModelAdapter = { mode: "live", available: async () => true, async generate(call) {
    roles.push(call.role); inputs.push(call.input); return { ...await scripted.model.generate(call), inputTokens: 10, outputTokens: 10 };
  } };
  return { model, roles, inputs };
}

test("Phase 5A-0: solution stage, machine-verified tier, debrief, spoiler lock and lookahead", { timeout: 240_000 }, async t => {
  const fixture = await testDatabase(); const { db, pool } = fixture.database;
  try {
    const problems: Array<[number, string, number]> = [[7200, "A", 1200], [7200, "B", 1200], [7200, "C", 1300], [7200, "D", 1300], [7200, "E", 1350], [7200, "F", 1250], [7200, "G", 1600]];
    for (const [contest, index, rating] of problems)
      await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url) values($1,$2,$3,$4,'PROGRAMMING',$5,true,$6)`,
        [`c:${contest}:${index}`, contest, index, `Sum ${index}`, rating, `https://codeforces.com/problemset/problem/${contest}/${index}`]);
    await importDataset(db, () => [
      JSON.stringify(row(7200, "A")), JSON.stringify(row(7200, "B")),
      JSON.stringify(row(7200, "C", { generated_checker: "checker.cpp" })),          // checker-required: never judged
      JSON.stringify(row(7200, "D", { official_tests_complete: false })),            // incomplete tests: never judged
      JSON.stringify(row(7200, "E")), JSON.stringify(row(7200, "F")), JSON.stringify(row(7200, "G")),
    ], REF);
    const keys = problems.map(([c, i]) => `c:${c}:${i}`);
    const config = liveConfig(fixture.config, keys);
    const knowledge = createKnowledgeService(pool);
    const flags = async (key: string) => (await pool.query(`with ${knowledgeCtes()} select id,test_verified,proof_reviewed,training_ready from current_versions where problem_key=$1`, [key])).rows[0];

    await t.test("a passing reference solution makes the analysis machine-verified, and only that", async () => {
      const live = liveScripted(); const worker = createReasoningService(db, pool, config, live.model);
      const queued = await worker.enqueue("c:7200:A");
      assert.equal((await worker.runOne(queued.jobId))?.status, "completed");
      assert.deepEqual(live.roles, ["analysis", "classification", "blind", "critique", "solution"]);
      const solutionInput = JSON.parse(live.inputs[4]);
      assert.deepEqual(solutionInput.limits, { timeLimitMs: 1000, memoryLimitMb: 256 });
      assert.equal(live.inputs.some(i => i.includes("Quarantined editorial") || i.includes("implementation\"")), false, "editorial and tags never reach any stage");
      const f = await flags("c:7200:A");
      assert.deepEqual([f.test_verified, f.proof_reviewed, f.training_ready], [true, false, false]);
      const { rows: [evidence] } = await pool.query("select outcome,evidence from reasoning_verification_results where analysis_id=$1 and method='official-tests'", [f.id]);
      assert.equal(evidence.outcome, "pass");
      assert.deepEqual([evidence.evidence.testCount, evidence.evidence.passed, evidence.evidence.datasetRef], [2, 2, REF]);
      const { rows: [solution] } = await pool.query("select solution_hash,prompt_version from reasoning_solutions where analysis_id=$1", [f.id]);
      assert.equal(evidence.evidence.solutionHash, solution.solution_hash);
      assert.equal(solution.prompt_version, "reference-solution/0.1");
      const found = await knowledge.search({ trust: "test-verified" });
      assert.deepEqual(found.items.map(i => [i.summary.key, i.summary.trust]), [["c:7200:A", "test-verified"]]);
      assert.equal((await knowledge.search({ trust: "training-ready" })).items.length, 0);
      assert.equal((await knowledge.search({ trust: "proof-reviewed" })).items.length, 0);
      const plan = await createBackfillService(pool, config, worker).plan("live");
      assert.equal(plan.items.some(i => i.key === "c:7200:A"), false, "a machine-verified problem is not planned again");
      assert.equal(plan.estimatedCalls, plan.items.length * 5);
    });

    await t.test("a wrong reference solution records the failing verdict and stays below the tier", async () => {
      const live = liveScripted({ solution: { outcome: "solution", language: "cpp17", source: SUM_SOLUTION.replace("a+b", "a-b"), reason: "" } });
      const worker = createReasoningService(db, pool, config, live.model);
      const queued = await worker.enqueue("c:7200:B");
      assert.equal((await worker.runOne(queued.jobId))?.status, "completed");
      const f = await flags("c:7200:B");
      assert.equal(f.test_verified, false);
      const { rows: [evidence] } = await pool.query("select outcome,evidence from reasoning_verification_results where analysis_id=$1 and method='official-tests'", [f.id]);
      assert.deepEqual([evidence.outcome, evidence.evidence.verdict, evidence.evidence.failedTest], ["fail", "wrong_answer", 0]);
    });

    await t.test("checker-required and incomplete-test problems make no solution call", async () => {
      for (const key of ["c:7200:C", "c:7200:D"]) {
        const live = liveScripted(); const worker = createReasoningService(db, pool, config, live.model);
        const queued = await worker.enqueue(key);
        assert.equal((await worker.runOne(queued.jobId))?.status, "completed");
        assert.equal(live.roles.includes("solution"), false, key);
        assert.equal((await flags(key)).test_verified, false, key);
      }
    });

    await t.test("solution failures complete with a typed no-program row and never verify", async () => {
      const cases: Array<[unknown, string]> = [
        [{ outcome: "refused", language: "", source: "", reason: "The analysis does not pin down the output." }, "solution_refused"],
        [{ outcome: "solution", language: "python3", source: "print(1)", reason: "" }, "solution_wrong_language"],
        [{ outcome: "solution", language: "cpp17", source: "   ", reason: "" }, "solution_empty"],
        [{ program: "int main(){}" }, "solution_malformed"],
      ];
      for (const [solution, code] of cases) {
        const scripted = scriptedModel({ solution });
        const worker = createReasoningService(db, pool, fixture.config, scripted.model);
        const queued = await worker.enqueue("c:7200:E", { revision: `failure-${code}` });
        const result = await worker.runOne(queued.jobId);
        assert.equal(result?.status, "completed", code);
        const { rows } = await pool.query("select 1 from reasoning_solutions s join reasoning_analysis_versions v on v.id=s.analysis_id where v.job_id=$1", [queued.jobId]);
        assert.equal(rows.length, 0, `${code} stores no solution`);
        const { rows: [ending] } = await pool.query(`select e.outcome,e.evidence->>'noProgram' as code from reasoning_verification_results e
          join reasoning_analysis_versions v on v.id=e.analysis_id where v.job_id=$1 and e.method='official-tests'`, [queued.jobId]);
        assert.deepEqual([ending.outcome, ending.code], ["inconclusive", code]);
      }
    });

    await t.test("debrief: owner only, after the attempt, editorial visible there only; accept and reject are private, the shared tier is the operator's", async () => {
      const api = await testApi(fixture.config, fixture.database);
      try {
        const owner = new Browser(api.base, config.APP_ORIGIN); const other = new Browser(api.base, config.APP_ORIGIN);
        const ownerId = (await owner.register()).response.data.user.id as number; const otherId = (await other.register()).response.data.user.id as number;
        const { rows: [assignment] } = await pool.query(`insert into training_assignments(user_id,day,problem_key,rating,purpose,priority,planned_minutes,thinking_budget_minutes,status)
          values($1,current_date,'c:7200:A',1200,'growth',1,30,20,'thinking') returning id`, [ownerId]);
        const route = `/api/training/assignments/${assignment.id}/debrief`;
        const before = await owner.request("GET", route);
        assert.equal(before.status, 409, "no debrief before the attempt is final");
        assert.equal(before.text.includes("Quarantined editorial"), false);
        await pool.query("update training_assignments set status='completed',outcome='unsolved',independent=false,finished_at=now() where id=$1", [assignment.id]);
        assert.equal((await other.request("GET", route)).status, 404, "another account cannot open it");
        const opened = await owner.request("GET", route);
        assert.equal(opened.status, 200);
        assert.equal(opened.data.analysis.label, "Machine-verified");
        assert.equal(opened.data.editorial.text, EDITORIAL);
        assert.deepEqual(opened.data.officialTests.testCount, 2);
        assert.ok(opened.data.solution.source.includes("a+b"));
        assert.ok(opened.data.concepts.length >= 72, "seeded taxonomy concepts are offered");

        // Decisions are private to each account (D3); the shared tier is the operator's (review 2026-11-30).
        const seen = { analysisId: opened.data.analysis.id, candidateHash: opened.data.analysis.candidateHash };
        assert.match(seen.candidateHash, /^[0-9a-f]{32,64}$/, "the debrief names the exact analysis it shows");
        const core = opened.data.discoveries.find((d: { kind: string }) => d.kind === "core").localId;
        const accept = { decision: "accept", rationale: "Reading the output condition first is the whole trick here.", ...seen,
          concepts: [{ conceptId: "discovery.representation-change", weight: 90, evidenceLocalId: core }, { conceptId: "skill.change-representation", weight: 60, evidenceLocalId: core }] };
        assert.equal((await owner.request("POST", route, { ...accept, concepts: [accept.concepts[1]] })).status, 400, "a primary discovery is required");
        assert.equal((await owner.request("POST", route, { ...accept, candidateHash: "0".repeat(64) })).status, 409, "a decision about a different analysis is refused");
        assert.equal((await owner.request("POST", route, { decision: accept.decision, rationale: accept.rationale, concepts: accept.concepts })).status, 400, "the analysis must be named");
        assert.equal((await other.request("POST", route, accept)).status, 404);
        const mappingBefore = (await pool.query("select count(*)::int as n from problem_concept_relationships where analysis_id=$1", [seen.analysisId])).rows[0].n;
        assert.equal((await owner.request("POST", route, accept)).status, 200);
        assert.deepEqual([(await flags("c:7200:A")).test_verified, (await flags("c:7200:A")).training_ready], [true, false], "a trainee's accept never changes the shared tier");
        assert.equal((await pool.query("select count(*)::int as n from problem_concept_relationships where analysis_id=$1", [seen.analysisId])).rows[0].n, mappingBefore, "nor the shared concept mapping");
        const mine = (await owner.request("GET", route)).data;
        assert.equal(mine.decision.decision, "accept");
        assert.deepEqual(mine.choices.map((c: { conceptId: string }) => c.conceptId), accept.concepts.map(c => c.conceptId));

        // Another trainee's decision stays theirs.
        const { rows: [otherAssignment] } = await pool.query(`insert into training_assignments(user_id,day,problem_key,rating,purpose,priority,planned_minutes,thinking_budget_minutes,status,outcome,independent,finished_at)
          values($1,current_date,'c:7200:A',1200,'growth',1,30,20,'completed','unsolved',false,now()) returning id`, [otherId]);
        const otherRoute = `/api/training/assignments/${otherAssignment.id}/debrief`;
        assert.equal((await other.request("GET", otherRoute)).data.decision, null, "another account never sees my decision");
        assert.equal((await other.request("POST", otherRoute, { decision: "reject", rationale: "The bottleneck described is not where I got stuck.", ...seen })).status, 200);
        assert.equal((await owner.request("GET", route)).data.decision.decision, "accept", "their reject does not touch mine");
        assert.equal((await flags("c:7200:A")).training_ready, false);

        // Only the operator review promotes the shared tier.
        await createVerificationService(pool).reviewTraining(seen.analysisId, { decision: "accept", reviewerRef: "operator", rationale: accept.rationale, concepts: accept.concepts });
        assert.equal((await flags("c:7200:A")).training_ready, true, "the operator review makes it training-ready");
        assert.equal((await knowledge.search({ trust: "training-ready" })).items[0]?.summary.trust, "training-ready");

        // Spoiler lock (CEO-18): the reasoning API never serves dataset analyses, at any tier.
        const spoiler = await owner.request("GET", "/api/reasoning/problems/c:7200:A");
        assert.equal(spoiler.status, 404);
        for (const field of ["candidate", "coreDiscovery", "algorithm", "proof", "Quarantined"]) assert.equal(spoiler.text.includes(field), false, field);
        const overview = await owner.request("GET", "/api/training/overview");
        assert.equal(overview.text.includes("coreDiscovery"), false, "the training overview carries no analysis content");
      } finally { await api.close(); }
    });

    await t.test("reviewTraining delegates dataset analyses to the debrief rules", async () => {
      const verifier = createVerificationService(pool);
      const f = await flags("c:7200:B");
      await assert.rejects(verifier.reviewTraining(f.id, { decision: "reject", reviewerRef: "fixture", rationale: "Not machine-verified, so this must be refused." }), /machine-verified/);
    });

    await t.test("lookahead: band window, ordering, and every exclusion", async () => {
      const api = await testApi(fixture.config, fixture.database);
      let userId: number;
      try { userId = (await new Browser(api.base, config.APP_ORIGIN).register()).response.data.user.id; } finally { await api.close(); }
      await pool.query(`insert into training_goals(user_id,target_rating,deadline,daily_minutes,training_days,intensity,focus,progression,time_zone)
        values($1,1400,'2027-06-01',60,'[1,2,3,4,5]','standard','balanced','adaptive','UTC')`, [userId]);
      await assert.rejects(selectLookahead(db, pool, userId + 1000), /goal/);
      // C2: with no Codeforces rating the band starts at 800, below the frozen reasoning range, so nothing is selected.
      const unrated = await selectLookahead(db, pool, userId, "2026-11-28");
      assert.deepEqual([unrated.status, unrated.band, unrated.keys], ["out_of_reasoning_range", 800, []]);
      await pool.query(`insert into user_cf_profiles(user_id,handle,handle_lower,active,rating) values($1,'look_cf','look_cf',true,1250)`, [userId]);
      const first = await selectLookahead(db, pool, userId, "2026-11-28");
      assert.deepEqual([first.band, first.window], [1200, [1200, 1399]]);
      // A is machine-verified, C needs a checker, D has incomplete tests, G is out of the window.
      // Ordered by distance from band+30 (F 1250, B 1200, E 1350), then key.
      assert.deepEqual(first.keys, ["c:7200:F", "c:7200:B", "c:7200:E"]);
      assert.equal(first.excluded.alreadyVerified, 1);
      await pool.query(`insert into training_assignments(user_id,day,problem_key,rating,purpose,priority,planned_minutes,thinking_budget_minutes,status,outcome)
        values($1,'2026-11-20','c:7200:B',1200,'growth',1,30,20,'completed','solved'),($1,'2026-11-25','c:7200:F',1250,'growth',1,30,20,'completed','unsolved')`, [userId]);
      const second = await selectLookahead(db, pool, userId, "2026-11-28");
      assert.deepEqual(second.keys, ["c:7200:E"]);
      assert.deepEqual([second.excluded.solved, second.excluded.recentlyAssigned], [1, 1]);
      assert.deepEqual((await selectLookahead(db, pool, userId, "2026-12-30")).keys, ["c:7200:F", "c:7200:E"], "the 14-day window expires");
    });
  } finally { await fixture.close(); }
});

test("planner: a machine-verified analysis adds a labeled +15 and changes nothing without one", () => {
  const goal = { targetRating: 1400, deadline: "2027-06-01", dailyMinutes: 60, trainingDays: [0, 1, 2, 3, 4, 5, 6], intensity: "standard" as const,
    focus: "growth" as const, progression: "adaptive" as const, timeZone: "UTC" };
  const base = (key: string, verifiedAnalysis?: boolean): Candidate => ({ key, rating: 1290, name: key, url: `https://codeforces.com/${key}`,
    contestStartAt: new Date("2020-01-01Z"), solvedCount: 1000, verifiedAnalysis });
  const run = (candidates: Candidate[]) => recommendDay({ goal, day: "2026-11-28", currentRating: 1200, candidates, history: [], cfSolved: new Set(), cfAttempted: new Set() });
  assert.equal(VERIFIED_ANALYSIS_BONUS, 15);
  assert.equal(run([base("c:1:A"), base("c:1:B")]).assignments[0].problemKey, "c:1:A", "ties break by key without analyses");
  assert.equal(run([base("c:1:A"), base("c:1:B", true)]).assignments[0].problemKey, "c:1:B", "the verified analysis wins the tie");
  // +15 outweighs the +12 recency bonus of a newer contest.
  const recent = { ...base("c:1:A"), contestStartAt: new Date("2026-06-01Z") };
  assert.equal(run([recent, base("c:1:B", true)]).assignments[0].problemKey, "c:1:B");
  assert.deepEqual(run([base("c:1:A"), base("c:1:B")]), run([base("c:1:A", false), base("c:1:B", false)]));
});

test("editorial isolation: only the dataset import, the debrief and evaluation touch problem_editorials", async () => {
  const root = path.join(import.meta.dirname, "..", "server");
  const files: string[] = [];
  async function walk(dir: string) { for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full); else if (/\.(ts|tsx)$/.test(entry.name)) files.push(full);
  } }
  await walk(root);
  const readers: string[] = [];
  for (const file of files) if (/problem_editorials|problemEditorials/.test(await readFile(file, "utf8"))) readers.push(path.relative(root, file));
  const allowed = new Set(["db/schema.ts", "reasoning/dataset.ts", "training/debrief.ts"]);
  assert.deepEqual(readers.filter(f => !allowed.has(f) && !f.startsWith("reasoning/evaluation/")), []);
  assert.ok(readers.includes("training/debrief.ts"));
});

