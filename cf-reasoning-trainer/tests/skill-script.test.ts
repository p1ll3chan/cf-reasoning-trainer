import assert from "node:assert/strict";
import { test } from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { auc, evaluate, fit, inUserHoldout, load, logLoss, parseTaskId, report } from "../script/skill";

const run = promisify(execFile);
const CUTOFF = Date.parse("2024-01-01T00:00:00Z") / 1000;
const TAGS = ["dp", "math", "greedy", "graphs"];

/** A small synthetic dataset: 40 users, 24 problems each, half before the cutoff. `flip` changes only test-set verdicts. */
function rows(flip: boolean) {
  const lines = ["handle,rating_at_submission,problem_rating,id_of_submission_task,verdict,time"];
  for (let u = 0; u < 40; u++) {
    const handle = `user${u}`, rating = 900 + u * 30;
    for (let k = 0; k < 24; k++) {
      const at = CUTOFF + (k - 12) * 86_400 * 7, problemRating = 800 + ((u * 7 + k * 13) % 16) * 100;
      const weak = TAGS[u % 4] === TAGS[k % 4];
      let solved = rating - problemRating + (weak ? -300 : 100) > -200;
      if (flip && (at >= CUTOFF || inUserHoldout(handle))) solved = !solved;
      const id = `${1000 + k}${"ABCD"[u % 4]}`;
      if (!solved) lines.push(`${handle},${rating}.0,${problemRating},${id},WRONG_ANSWER,${at}`);
      else lines.push(`${handle},${rating}.0,${problemRating},${id},OK,${at + 60}`, `${handle},${rating}.0,${problemRating},${id},COMPILATION_ERROR,${at}`);
    }
  }
  lines.push("user99,,1200,1000A,OK,1700000000"); // unrated: dropped
  return lines.join("\n") + "\n";
}
function catalog() {
  const problems = [];
  for (let k = 0; k < 24; k++) for (const index of "ABCD") problems.push({ contestId: 1000 + k, index, tags: [TAGS[k % 4], "*special"] });
  return JSON.stringify({ status: "OK", result: { problems, problemStatistics: [] } });
}
async function fixture(dir: string, name: string, flip: boolean) {
  await writeFile(path.join(dir, `${name}.csv`), rows(flip));
  await run("zip", ["-q", "-j", path.join(dir, `${name}.zip`), path.join(dir, `${name}.csv`)]);
  return path.join(dir, `${name}.zip`);
}

test("task ids, metrics and the holdout are deterministic", () => {
  assert.deepEqual(["2034G1", "1850C", "123", "1GP1", "100ZC"].map(parseTaskId), ["c:2034:G1", "c:1850:C", null, null, null]);
  assert.equal(auc(Float64Array.from([0.1, 0.4, 0.35, 0.8]), Uint8Array.from([0, 0, 1, 1])), 0.75);
  assert.equal(auc(Float64Array.from([0.5, 0.5]), Uint8Array.from([0, 1])), 0.5);
  assert(Math.abs(logLoss(Float64Array.from([0.5]), Uint8Array.from([1])) - Math.log(2)) < 1e-12);
  assert.equal(inUserHoldout("user1"), inUserHoldout("user1"));
});

test("load, fit and evaluate: train-only fitting, prequential test sets and a report with the gate", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "cf-skill-"));
  try {
    const catalogPath = path.join(dir, "catalog.json");
    await writeFile(catalogPath, catalog());
    const data = await load(await fixture(dir, "base", false), catalogPath);
    assert.equal(data.users, 41);
    assert.equal(data.counts.attempts, 40 * 24 + 1);
    assert.equal(data.counts.droppedNoRating, 1);
    assert.equal(data.length, 40 * 24);
    assert.equal(data.counts.attemptsTagged, 40 * 24 + 1);
    assert.deepEqual(data.problemTags[0], ["dp"], "*special is dropped");

    const priors = fit(data, CUTOFF, "2024-01-01", () => {});
    assert.equal(priors.cutoff, "2024-01-01");
    assert(Number.isFinite(priors.a) && priors.b > 0);
    // Changing every test-set verdict leaves the fitted priors unchanged: fitting never reads test rows.
    const flipped = await load(await fixture(dir, "flipped", true), catalogPath);
    assert.deepEqual(fit(flipped, CUTOFF, "2024-01-01", () => {}), priors);

    const result = evaluate(data, priors, CUTOFF);
    let holdout = 0, later = 0, train = 0;
    for (let u = 0; u < data.users; u++) for (let i = data.userStart[u]; i < data.userStart[u + 1]; i++) {
      if (data.userHoldout[u]) holdout++; else if (data.at[i] >= CUTOFF) later++; else train++;
    }
    assert(holdout > 0 && later > 0);
    assert.deepEqual([result.user.attempts, result.time.attempts, result.trainAttempts], [holdout, later, train]);
    assert.equal(result.time.constant.auc, 0.5);
    const markdown = report(data, priors, result);
    assert.match(markdown, /\*\*Gate \(D35\): (PASSED|NOT MET)\.\*\*/);
    assert.match(markdown, /Later attempts \(time split\)/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
