import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { judge, sameOutput, type JudgeInput } from "../server/reasoning/runner";

const fixture = (name: string) => readFile(path.join(import.meta.dirname, "fixtures", "runner", `${name}.cpp`), "utf8");
const sum = [{ input: "3 4\n", output: "7\n" }, { input: "-5 10\n", output: "5" }];
const judged = async (name: string, extra: Partial<JudgeInput> = {}) => {
  const result = await judge({ language: "cpp17", source: await fixture(name), tests: sum, timeLimitMs: 1000, memoryLimitMb: 64, ...extra });
  assert.equal(result.status, "judged", name);
  return result as Extract<typeof result, { status: "judged" }>;
};

test("output comparison trims trailing whitespace per line and trailing blank lines only", () => {
  assert.equal(sameOutput("7  \n\n", "7"), true);
  assert.equal(sameOutput("1 2\r\n3\t\n", "1 2\n3\n"), true);
  assert.equal(sameOutput(" 7", "7"), false);
  assert.equal(sameOutput("1  2", "1 2"), false);
  assert.equal(sameOutput("7\n\n8", "7\n8"), false);
});

test("runner reports unavailable without the sandbox tools", async () => {
  const result = await judge({ language: "cpp17", source: "int main(){}", tests: sum, timeLimitMs: 1000, memoryLimitMb: 64 },
    { tools: { bwrap: "/nonexistent/bwrap" } });
  assert.equal(result.status, "unavailable");
  assert.match(result.status === "unavailable" ? result.reason : "", /bwrap/);
});

test("runner verdicts for the committed fixture programs", { timeout: 180_000 }, async t => {
  await t.test("accepted, with per-test results and hashes", async () => {
    const r = await judged("accepted");
    assert.deepEqual([r.verdict, r.passed, r.total, r.failedTest], ["accepted", 2, 2, null]);
    assert.equal(r.tests.length, 2); assert.match(r.sourceHash, /^[0-9a-f]{64}$/); assert.match(r.testsHash, /^[0-9a-f]{64}$/);
  });
  await t.test("wrong answer stops at the first failing test", async () => {
    const r = await judged("wrong-answer");
    assert.deepEqual([r.verdict, r.passed, r.failedTest, r.tests.length], ["wrong_answer", 0, 0, 1]);
  });
  for (const [name, verdict] of [["time-limit", "time_limit"], ["sleep-forever", "time_limit"], ["memory-limit", "memory_limit"],
    ["runtime-error", "runtime_error"], ["output-flood", "output_limit"]] as const) {
    await t.test(`${name} gives ${verdict}`, async () => {
      const started = Date.now();
      const r = await judged(name);
      assert.equal(r.verdict, verdict);
      assert.ok(Date.now() - started < 15_000, `${name} is stopped by the runner's own limits`);
    });
  }
  await t.test("no network and no writable filesystem inside the sandbox", async () => {
    for (const name of ["network", "filesystem-write"]) {
      const r = await judged(name, { tests: [{ input: "", output: "blocked\n" }] });
      assert.equal(r.verdict, "accepted", `${name} must print "blocked"`);
    }
  });
  await t.test("compile sandbox: host files, stdin and template bombs fail safely", async () => {
    const passwd = await readFile("/etc/passwd", "utf8").catch(() => "");
    const firstLine = passwd.split("\n")[0];
    for (const name of ["include-passwd", "include-stdin", "template-bomb"]) {
      const started = Date.now();
      const r = await judged(name);
      assert.equal(r.verdict, "compile_error", name);
      assert.ok(r.diagnostics !== null && r.diagnostics.length <= 1024 * 1024, `${name} diagnostics are capped`);
      if (firstLine) assert.equal(r.diagnostics!.includes(firstLine), false, `${name} leaks no host file content`);
      assert.ok(Date.now() - started < 20_000, `${name} is bounded`);
    }
  });
});

test("runner removes its scratch directory even when judging throws", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "cf-runner-test-"));
  try {
    await assert.rejects(judge({ language: "cpp17", source: await fixture("accepted"),
      tests: [{ input: 5 as unknown as string, output: "7" }], timeLimitMs: 1000, memoryLimitMb: 64 }, { scratchRoot: root }));
    assert.deepEqual(await readdir(root), []);
    await judge({ language: "cpp17", source: await fixture("accepted"), tests: sum, timeLimitMs: 1000, memoryLimitMb: 64 }, { scratchRoot: root });
    assert.deepEqual(await readdir(root), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("runner rejects inputs outside its contract before touching the sandbox", async () => {
  const base: JudgeInput = { language: "cpp17", source: "int main(){}", tests: sum, timeLimitMs: 1000, memoryLimitMb: 64 };
  await assert.rejects(judge({ ...base, source: "  " }), /empty/);
  await assert.rejects(judge({ ...base, tests: [] }), /No official tests/);
  await assert.rejects(judge({ ...base, timeLimitMs: 50 }), /Time limit/);
  await assert.rejects(judge({ ...base, memoryLimitMb: 4096 }), /Memory limit/);
  await assert.rejects(judge({ ...base, language: "python3" as "cpp17" }), /C\+\+17/);
});
