import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { oddsText, periodText } from "../client/src/lib/goal-odds";
import { evaluateHorizon, fitCorrection, fitHazard, GAP_FEATURES, loadHistories, random, snapshots, type History } from "../script/target-fit";
import { CORRECTION_COUNT, FEATURE_COUNT, MAX_DAYS, parseTargetModel, reachChance, targetState } from "../server/training/target-model";

const DAY = 86_400, T0 = Date.parse("2022-01-01T00:00:00Z") / 1000;

test("target state: only the past counts, and a new account's jump from 0 is not a trend", () => {
  const points = [{ at: T0, rating: 400 }, { at: T0 + 100 * DAY, rating: 900 }, { at: T0 + 150 * DAY, rating: 800 }, { at: T0 + 200 * DAY, rating: 2000 }];
  assert.deepEqual(targetState(points, T0 + 160 * DAY), { rating: 800, contests: 3, recent90: 2, recent180: 3, sinceDays: 10, change90: -100, change180: 400, peak: 900 });
  assert.equal(targetState(points, T0 - 1), null, "no contest yet");
  assert.equal(targetState(points, T0 + 400 * DAY), null, "not active in the last 180 days");
  assert.equal(targetState(points.slice(0, 1), T0 + DAY)!.change90, 0);
});

test("loading: one history per hashed handle in time order, veterans marked", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "ratings-"));
  try {
    await writeFile(path.join(dir, "2.csv.gz"), gzipSync(`00aa,${T0 + DAY},500,600\nffbb,${T0 + DAY},1500,1510`));
    await writeFile(path.join(dir, "1.csv.gz"), gzipSync(`00aa,${T0},0,500`));
    await writeFile(path.join(dir, "3.csv.gz"), gzipSync(""));
    const { users, rows, contests } = await loadHistories(dir);
    assert.deepEqual([users.length, rows, contests], [2, 3, 2]);
    assert.deepEqual(users[0], { id: "00aa", points: [{ at: T0, rating: 500 }, { at: T0 + DAY, rating: 600 }], contestsBefore: 0, holdout: true });
    assert.equal(users[1].contestsBefore, 6);
  } finally { await rm(dir, { recursive: true }); }
});

/** Random-walk users; some drift up, and some quit for good. */
function simulate(count: number, seed: number): History[] {
  const rng = random(seed);
  return Array.from({ length: count }, (_, u) => {
    let rating = 900 + Math.floor(rng() * 800), at = T0 - 200 * DAY * rng();
    const drift = rng() * 12 - 4, every = 7 + rng() * 40, points = [];
    while (at < T0 + 900 * DAY) { points.push({ at: Math.round(at), rating: Math.round(rating) }); rating += drift + (rng() + rng() + rng() - 1.5) * 80; at += every * DAY * (0.5 + rng()); if (rng() < 0.02) break; }
    return { id: String(u), points, contestsBefore: 6, holdout: u % 5 === 0 };
  });
}

test("fit: calibrated on unseen later users, better than gap-only, blind to anything after the cutoff", () => {
  const users = simulate(6000, 7), cutoff = T0 + 450 * DAY, end = T0 + 900 * DAY;
  const train = snapshots(users, false, T0, cutoff, 1, 1), held = snapshots(users, true, cutoff, end, 1, 2);
  assert.ok(train.every(e => !users[e.user].holdout) && held.every(e => users[e.user].holdout && e.at >= cutoff));
  const weights = fitHazard(train, cutoff), base = fitHazard(train, cutoff, GAP_FEATURES), model = { weights, correction: fitCorrection(train, weights, cutoff) };
  assert.ok(base.every((w, i) => GAP_FEATURES.includes(i) || w === 0));
  const r = evaluateHorizon(users, held, model, base, 90, end);
  assert.ok(r.ece < 0.03, `calibration error ${r.ece}`);
  assert.ok(r.model.auc > r.baseline.auc && r.model.logLoss < r.baseline.logLoss);

  // Rewriting everything after the cutoff must not change the weights.
  const altered = users.map(h => ({ ...h, points: h.points.map(p => p.at > cutoff ? { ...p, rating: 3000 } : p) }));
  const again = snapshots(altered, false, T0, cutoff, 1, 1), refit = fitHazard(again, cutoff);
  assert.deepEqual({ weights: refit, correction: fitCorrection(again, refit, cutoff) }, model);

  const state = targetState(users[1].points, users[1].points[0].at + DAY, 6)!;
  const chances = [1, 14, 30, 90, 180, MAX_DAYS, MAX_DAYS + 500].map(d => reachChance(model, state, state.rating + 100, d));
  assert.ok(chances.every((c, i) => c > 0 && c < 1 && (!i || c >= chances[i - 1])), "more time never lowers the chance");
  assert.equal(chances[5], chances[6], "capped at the longest fitted horizon");
  assert.equal(reachChance(model, state, state.rating, 30), 1);
});

test("a damaged model file is refused", () => {
  assert.throws(() => parseTargetModel({ version: 1, weights: [1, 2] }), /Invalid target model/);
  assert.equal(parseTargetModel({ version: 1, source: "", cutoff: "", weights: Array(FEATURE_COUNT).fill(0), correction: Array(CORRECTION_COUNT).fill(0) }).weights.length, FEATURE_COUNT);
});

test("wording: tenths with open ends, never a certainty", () => {
  assert.deepEqual([0, 0.049, 0.06, 0.34, 0.649, 0.89, 1].map(oddsText),
    ["Fewer than 1 in 20", "Fewer than 1 in 20", "About 1 in 10", "About 3 in 10", "About 6 in 10", "About 9 in 10", "About 9 in 10 or more"]);
  assert.deepEqual([30, 90, 364].map(periodText), ["30 days", "3 months", "12 months"]);
});
