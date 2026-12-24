import assert from "node:assert/strict";
import { test } from "node:test";
import { formatReport, handleAttempts, scoreHandle, type HandleAttempt } from "../script/skill-handle";
import { NEUTRAL_PRIORS, type Priors } from "../server/training/skill-model";
import type { CfRatingChange, CfSubmission } from "../server/codeforces/types";

const DAY = 86_400, SINCE = Date.parse("2024-01-01T00:00:00Z") / 1000;
const priors: Priors = { ...NEUTRAL_PRIORS, cutoff: "2024-01-01", residualRate: 160, tagRate: 160 };

function submission(id: number, at: number, contestId: number, index: string, verdict: string, rating?: number, tags: string[] = ["dp"]): CfSubmission {
  return { id, contestId, creationTimeSeconds: at, problem: { contestId, index, name: "P", type: "PROGRAMMING", rating, tags },
    author: { participantType: "PRACTICE" }, programmingLanguage: "C++", verdict, testset: "TESTS", passedTestCount: 0, timeConsumedMillis: 0, memoryConsumedBytes: 0 };
}
const change = (at: number, newRating: number): CfRatingChange => ({ contestId: 1, contestName: "R", handle: "h", rank: 1, ratingUpdateTimeSeconds: at, oldRating: 0, newRating });

test("eval-handle attempts: one per problem, rating from the history, unrated problems dropped", () => {
  const t0 = SINCE - 100 * DAY;
  const attempts = handleAttempts([
    submission(1, t0, 10, "A", "WRONG_ANSWER", 1200), submission(2, t0 + DAY, 10, "A", "OK", 1200),
    submission(3, t0 + 60 * DAY, 11, "B", "OK", 1500),
    submission(4, t0 + 61 * DAY, 12, "C", "OK"), // no problem rating: not an attempt the model can score
    submission(5, t0 + 62 * DAY, 13, "D", "COMPILATION_ERROR", 1300), // ignored verdict only
  ], [change(t0 + 30 * DAY, 1400)]);
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts.map(a => [a.problemRating, a.solved, a.rating, a.rated]), [[1200, true, 800, false], [1500, true, 1400, true]]);
});

test("eval-handle scores: only attempts from `since` are scored; the model learns from all of them", () => {
  // A user whose rating says 1500 but who solves dp far above it: the residual and tag offset should learn that.
  const attempts: HandleAttempt[] = [];
  for (let i = 0; i < 300; i++) {
    const problemRating = 1000 + (i % 15) * 100;
    attempts.push({ at: SINCE + (i - 100) * DAY, rating: 1500, problemRating, tags: i % 2 ? ["dp"] : ["graphs"], rated: true,
      solved: i % 2 ? problemRating <= 2200 : problemRating <= 1500 });
  }
  const r = scoreHandle(attempts, priors, SINCE, 200);
  assert.equal(r.attempts.learnedBefore, 100);
  assert.equal(r.attempts.scored, 200);
  assert.ok(r.model.auc! > r.baseline.auc!, `model ${r.model.auc} vs baseline ${r.baseline.auc}`);
  assert.ok(r.model.logLoss! < r.baseline.logLoss!);
  assert.equal(r.beatsBaseline, true);
  assert.ok(r.interval95 && r.interval95.modelAuc[0]! <= r.model.auc! && r.model.auc! <= r.interval95.modelAuc[1]!);
  assert.equal(r.bands.reduce((s, b) => s + b.attempts, 0), 200);
  // Same input, same bootstrap seed: the same interval.
  assert.deepEqual(scoreHandle(attempts, priors, SINCE, 200).interval95, r.interval95);
  assert.match(formatReport("h", r, priors), /beats the rating-only baseline on both scores/);
});

test("eval-handle scores: nothing to measure when every scored attempt was solved", () => {
  const attempts: HandleAttempt[] = [{ at: SINCE + DAY, rating: 1200, problemRating: 1000, tags: [], rated: true, solved: true }];
  const r = scoreHandle(attempts, priors, SINCE);
  assert.equal(r.model.auc, null);
  assert.equal(r.interval95, null);
  assert.equal(r.beatsBaseline, null);
  assert.match(formatReport("h", r, priors), /Not enough scored attempts/);
});
