// Regressions from the 2026-11-30 /review of PR #2: live solution-stage failures
// end the job, the sandbox is proven before any paid call, and official-test
// evidence counts only for the current test set.
import { test } from "node:test";
import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Config } from "../server/config";
import { importDataset, type DatasetRow } from "../server/reasoning/dataset";
import { knowledgeCtes } from "../server/reasoning/knowledge-sql";
import { createReasoningService } from "../server/reasoning/service";
import { judge, runnerAvailable } from "../server/reasoning/runner";
import type { ModelAdapter, ModelCall } from "../server/reasoning/model";
import { scriptedModel, SUM_SOLUTION } from "./reasoning-fixtures";
import { testDatabase } from "./helpers";

const REF = "fbe3f6e903ee854eec2e69e9d96d0306cde59baf";
// One clock for every import, so a re-import keeps the same statement version.
const IMPORTED_AT = new Date("2026-11-28T00:00:00Z");
const TESTS = [{ input: "3 4\n", output: "7\n" }, { input: "1 1\n", output: "2\n" }];
function row(index: string, extra: Partial<DatasetRow> = {}): DatasetRow {
  return { id: `7300/${index}`, contest_id: "7300", index, aliases: [], title: `Sum ${index}`,
    description: "Given two integers a and b, print their sum.", input_format: "One line contains a and b ($1 \\le a, b \\le 10^9$).",
    output_format: "Print a+b.", note: null, examples: [{ input: "3 4\n", output: "7\n" }], time_limit: 1, memory_limit: 256,
    editorial: null, tags: [], official_tests: TESTS, official_tests_complete: true, input_mode: "stdio", generated_checker: null,
    generated_tests: 0, split: "train", ...extra };
}
function liveConfig(base: Config, keys: string[]): Config {
  return { ...base, AI_ENABLED: "true", AI_DRY_RUN: "false", AI_PROVIDER: "openai", AI_SPEND_LIMIT_USD: 10, AI_PAID_APPROVAL_ID: "simulated-human-approval",
    AI_APPROVED_PROBLEM_KEYS: keys.join(","), OPENAI_STANDARD_MODEL: "simulated-standard", OPENAI_STRONG_MODEL: "simulated-strong",
    OPENAI_STANDARD_INPUT_USD_PER_M: 1, OPENAI_STANDARD_OUTPUT_USD_PER_M: 1, OPENAI_STRONG_INPUT_USD_PER_M: 1, OPENAI_STRONG_OUTPUT_USD_PER_M: 1 };
}
// Live path, no network. Solution answers are taken in order; the last one repeats.
function live(solutions: unknown[] = []) {
  const scripted = scriptedModel(); const roles: string[] = []; let solutionCalls = 0;
  const model: ModelAdapter = { mode: "live", available: async () => true, async generate(call: ModelCall) {
    roles.push(call.role);
    if (call.role === "solution" && solutions.length) {
      const value = solutions[Math.min(solutionCalls++, solutions.length - 1)];
      return { value, responseId: null, inputTokens: 10, outputTokens: 10, modelId: call.modelId };
    }
    return { ...await scripted.model.generate(call), inputTokens: 10, outputTokens: 10 };
  } };
  return { model, roles };
}
const valid = { outcome: "solution", language: "cpp17", source: SUM_SOLUTION, reason: "" };

test("review fixes: no-program endings, sandbox before paid calls, evidence bound to the current tests", { timeout: 240_000 }, async t => {
  const fixture = await testDatabase(); const { db, pool } = fixture.database;
  try {
    const indexes = ["A", "B", "C", "D", "E"];
    for (const index of indexes)
      await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url) values($1,7300,$2,$3,'PROGRAMMING',1200,true,$4)`,
        [`c:7300:${index}`, index, `Sum ${index}`, `https://codeforces.com/problemset/problem/7300/${index}`]);
    await importDataset(db, () => indexes.map(index => JSON.stringify(row(index))), REF, { now: IMPORTED_AT });
    const config = liveConfig(fixture.config, indexes.map(index => `c:7300:${index}`));
    const flags = async (key: string) => (await pool.query(`with ${knowledgeCtes()} select id,test_verified from current_versions where problem_key=$1`, [key])).rows[0];
    const officialRows = async (analysisId: string) => (await pool.query(
      "select outcome,evidence from reasoning_verification_results where analysis_id=$1 and method='official-tests' order by created_at,id", [analysisId])).rows;

    await t.test("a live refusal completes the job with a no-program row instead of blocking it", async () => {
      const run = live([{ outcome: "refused", language: "", source: "", reason: "Not determined." }]);
      const worker = createReasoningService(db, pool, config, run.model);
      const result = await worker.runOne((await worker.enqueue("c:7300:A")).jobId);
      assert.equal(result?.status, "completed");
      const f = await flags("c:7300:A");
      assert.equal(f.test_verified, false);
      const [evidence] = await officialRows(f.id);
      assert.deepEqual([evidence.outcome, evidence.evidence.noProgram], ["inconclusive", "solution_refused"]);
    });

    await t.test("malformed solutions retry inside the attempt, then end with a no-program row", async () => {
      const recovered = live([{ program: "int main(){}" }, valid]);
      const worker = createReasoningService(db, pool, config, recovered.model);
      assert.equal((await worker.runOne((await worker.enqueue("c:7300:B")).jobId))?.status, "completed");
      assert.equal(recovered.roles.filter(role => role === "solution").length, 2);
      assert.equal((await flags("c:7300:B")).test_verified, true);

      const broken = live([{ program: "int main(){}" }]);
      const again = createReasoningService(db, pool, config, broken.model);
      assert.equal((await again.runOne((await again.enqueue("c:7300:C")).jobId))?.status, "completed");
      assert.equal(broken.roles.filter(role => role === "solution").length, config.AI_MAX_ATTEMPTS);
      const [evidence] = await officialRows((await flags("c:7300:C")).id);
      assert.deepEqual([evidence.outcome, evidence.evidence.noProgram], ["inconclusive", "solution_malformed"]);
    });

    await t.test("a missing sandbox blocks a judgeable dataset job before any paid call", async () => {
      const run = live();
      const worker = createReasoningService(db, pool, config, run.model, { runnerAvailable: async () => false });
      const result = await worker.runOne((await worker.enqueue("c:7300:D")).jobId);
      assert.deepEqual([result?.status, result?.errorCode], ["blocked", "runner_unavailable"]);
      assert.deepEqual(run.roles, []);
    });

    await t.test("a pass stops counting when the current test set or judgeability changes", async () => {
      const run = live();
      const worker = createReasoningService(db, pool, config, run.model);
      const first = await worker.runOne((await worker.enqueue("c:7300:E")).jobId);
      assert.equal(first?.status, "completed", JSON.stringify(first));
      assert.equal((await flags("c:7300:E"))?.test_verified, true, "verified on the imported tests");
      await importDataset(db, () => [JSON.stringify(row("E", { official_tests: [...TESTS, { input: "2 2\n", output: "4\n" }] }))], REF, { now: IMPORTED_AT });
      assert.equal((await flags("c:7300:E")).test_verified, false, "new official tests invalidate the old pass");
      await importDataset(db, () => [JSON.stringify(row("E"))], REF, { now: IMPORTED_AT });
      assert.equal((await flags("c:7300:E")).test_verified, true, "the original set is current again");
      await importDataset(db, () => [JSON.stringify(row("E", { generated_checker: "checker.cpp" }))], REF, { now: IMPORTED_AT });
      // A checker changes the statement's sample comparison, so the old analysis may no longer be current at all.
      assert.equal((await flags("c:7300:E"))?.test_verified ?? false, false, "a checker-required problem is never test-verified");
    });

    // P1-c: the lease covers the solution call and judging, and belongs to one claim.
    await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url) values
      ('c:7300:F',7300,'F','Sum F','PROGRAMMING',1200,true,'https://codeforces.com/problemset/problem/7300/F'),
      ('c:7300:G',7300,'G','Sum G','PROGRAMMING',1200,true,'https://codeforces.com/problemset/problem/7300/G')`);
    await importDataset(db, () => [JSON.stringify(row("F")), JSON.stringify(row("G"))], REF, { now: IMPORTED_AT });
    const leaseConfig = liveConfig(fixture.config, ["c:7300:F", "c:7300:G"]);

    await t.test("judging starts with the lease extended past the judging budget", async () => {
      let jobId = ""; let leaseAtJudge = 0;
      const run = live([]);
      const generate = run.model.generate.bind(run.model);
      run.model.generate = async (call: ModelCall) => {
        // The claim's lease is nearly gone by the time the solution arrives.
        if (call.role === "solution") await pool.query("update analysis_jobs set lease_until=now()+interval '1 second' where id=$1", [jobId]);
        return generate(call);
      };
      const worker = createReasoningService(db, pool, leaseConfig, run.model, { judge: async input => {
        leaseAtJudge = (await pool.query("select extract(epoch from lease_until-now())*1000 as ms from analysis_jobs where id=$1", [jobId])).rows[0].ms;
        return judge(input);
      } });
      jobId = (await worker.enqueue("c:7300:F")).jobId ?? "";
      assert.equal((await worker.runOne(jobId))?.status, "completed");
      assert.ok(leaseAtJudge >= TESTS.length * 3 * 1000 + 10_000, `lease at judge time was ${Math.round(leaseAtJudge)} ms`);
    });

    await t.test("a worker that lost its claim writes nothing and leaves the job to the new owner", async () => {
      let jobId = "";
      const run = live([]);
      const generate = run.model.generate.bind(run.model);
      run.model.generate = async (call: ModelCall) => {
        // Another worker re-claims the job while this one waits on the solution.
        if (call.role === "solution") await pool.query("update analysis_jobs set attempts=attempts+1,lease_until=now()+interval '1 hour' where id=$1", [jobId]);
        return generate(call);
      };
      const worker = createReasoningService(db, pool, leaseConfig, run.model);
      jobId = (await worker.enqueue("c:7300:G")).jobId ?? "";
      const result = await worker.runOne(jobId);
      assert.equal(result?.errorCode, "lease_lost");
      const { rows: [job] } = await pool.query("select status,attempts from analysis_jobs where id=$1", [jobId]);
      assert.deepEqual([job.status, job.attempts], ["running", 2], "the new owner's claim is untouched");
      const { rows } = await pool.query(`select 1 from reasoning_verification_results e join reasoning_analysis_versions v on v.id=e.analysis_id
        where v.job_id=$1 and e.method='official-tests'`, [jobId]);
      assert.equal(rows.length, 0, "no official-tests row from the stale worker");
    });

    await t.test("one official-tests row per analysis hash and test set", async () => {
      const f = await flags("c:7300:F");
      const { rows: [existing] } = await pool.query("select evidence from reasoning_verification_results where analysis_id=$1 and method='official-tests'", [f.id]);
      await assert.rejects(pool.query(`insert into reasoning_verification_results(analysis_id,method,outcome,scope,evidence,actor_ref)
        values($1,'official-tests','fail','duplicate',$2,'test')`, [f.id, existing.evidence]), { code: "23505" });
    });
  } finally { await fixture.close(); }
});

test("runner: a sandbox that cannot start is unavailable, never a verdict", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cf-fake-bwrap-"));
  try {
    const fake = path.join(dir, "bwrap");
    await writeFile(fake, "#!/bin/sh\necho 'bwrap: setting up uid map: Permission denied' >&2\nexit 1\n");
    await chmod(fake, 0o755);
    assert.equal(await runnerAvailable({ bwrap: fake }), false);
    const result = await judge({ language: "cpp17", source: SUM_SOLUTION, tests: TESTS, timeLimitMs: 1000, memoryLimitMb: 64 }, { tools: { bwrap: fake } });
    assert.equal(result.status, "unavailable");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("runner: a program that prints a bwrap-style error still gets a verdict", { skip: !(await runnerAvailable()) && "no working sandbox" }, async () => {
  const source = "#include <cstdio>\nint main(){std::fputs(\"bwrap: setting up uid map: Permission denied\\n\",stderr);return 1;}\n";
  const result = await judge({ language: "cpp17", source, tests: TESTS, timeLimitMs: 1000, memoryLimitMb: 64 });
  assert.equal(result.status, "judged");
  assert.equal(result.status === "judged" ? result.verdict : null, "runtime_error");
  assert.equal(await runnerAvailable(), true, "a program's own output never marks the sandbox broken");
});

// P1-b (user decision D4): each judging run is one systemd scope with a task and memory ceiling.
const FORK_PROBE = `#include <cstdio>
#include <unistd.h>
int main(){int ok=0;for(int i=0;i<300;i++){pid_t p=fork();if(p==0){close(0);close(1);close(2);sleep(1);_exit(0);}if(p<0)break;ok++;}
std::puts(ok<300?"capped":"uncapped");return 0;}
`;
const MEMORY_FAN_OUT = `#include <cstdio>
#include <cstdlib>
#include <sys/wait.h>
#include <unistd.h>
int main(){for(int i=0;i<8;i++){if(fork()==0){char*p=(char*)std::malloc(40<<20);if(!p)_exit(3);volatile char*v=p;for(int k=0;k<(40<<20);k+=4096)v[k]=1;sleep(1);_exit(0);}}
int all=1,s;while(wait(&s)>0)if(!WIFEXITED(s)||WEXITSTATUS(s)!=0)all=0;std::puts(all?"ok":"killed");return 0;}
`;
test("runner: a forking program hits the scope's task ceiling", { skip: !(await runnerAvailable()) && "no working sandbox", timeout: 60_000 }, async () => {
  const result = await judge({ language: "cpp17", source: FORK_PROBE, tests: [{ input: "", output: "capped\n" }], timeLimitMs: 2000, memoryLimitMb: 64 });
  assert.equal(result.status === "judged" ? result.verdict : result.status, "accepted", "fork fails before 300 children");
});
test("runner: children cannot together exceed the run's memory ceiling", { skip: !(await runnerAvailable()) && "no working sandbox", timeout: 60_000 }, async () => {
  // 8 children x 40 MB each fit their own 64 MB limit but not one shared ceiling.
  const result = await judge({ language: "cpp17", source: MEMORY_FAN_OUT, tests: [{ input: "", output: "ok\n" }], timeLimitMs: 3000, memoryLimitMb: 64 });
  assert.equal(result.status, "judged");
  assert.notEqual(result.status === "judged" ? result.verdict : null, "accepted", "the shared ceiling kills some children");
});
test("runner: a machine whose systemd scopes fail is unavailable", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cf-fake-scope-"));
  try {
    const fake = path.join(dir, "systemd-run");
    await writeFile(fake, "#!/bin/sh\necho 'Failed to connect to bus: No medium found' >&2\nexit 1\n");
    await chmod(fake, 0o755);
    assert.equal(await runnerAvailable({ systemdRun: fake }), false);
    const result = await judge({ language: "cpp17", source: SUM_SOLUTION, tests: TESTS, timeLimitMs: 1000, memoryLimitMb: 64 }, { tools: { systemdRun: fake } });
    assert.equal(result.status, "unavailable");
  } finally { await rm(dir, { recursive: true, force: true }); }
});
