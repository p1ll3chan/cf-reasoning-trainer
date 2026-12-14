import assert from "node:assert/strict";
import { test } from "node:test";
import { NO_STRETCH_REASON, recommendDay, type Candidate, type Ranker } from "../server/training/planner";
import { NEUTRAL_PRIORS, eloProbability, newState, parsePriors, stretchRanker, type Priors } from "../server/training/skill-model";
import { loadSkillPriors } from "../server/training/skill-priors";
import { createTrainingService, skillAttempts, strategyFor } from "../server/training/service";
import { cfProblems, cfProfiles, users } from "../server/db/schema";
import type { GoalInput } from "../shared/training";
import { testDatabase } from "./helpers";

const goal: GoalInput = { targetRating: 1400, deadline: "2026-12-31", dailyMinutes: 60,
  trainingDays: [0, 1, 2, 3, 4, 5, 6], intensity: "standard", focus: "balanced", progression: "strict-band", timeZone: "UTC" };
const candidate = (key: string, rating: number, tags: string[] = []): Candidate => ({ key, rating, name: key, url: `https://codeforces.com/problemset/problem/100/${key}`,
  contestStartAt: new Date("2026-09-01T00:00:00Z"), solvedCount: 100, tags });
const base = { goal, day: "2026-10-13", currentRating: 1200, history: [], cfSolved: new Set<string>(), cfAttempted: new Set<string>() };
const priors: Priors = { ...NEUTRAL_PRIORS, residualRate: 40, tagRate: 80, shrink: 2 };

test("skill mode: the ranker sees every open candidate in the training range, and picks carry strategy and reason", () => {
  const seen: string[][] = [];
  const ranker: Ranker = { band: 900, pick(purpose, eligible) { seen.push(eligible.map(c => c.key)); const item = eligible.find(c => c.rating === 900)!; return { item, reason: `${purpose} pick` }; } };
  const candidates = [candidate("A", 900), candidate("B", 900), candidate("C", 900), candidate("D", 3000), candidate("E", 799), candidate("S", 900), candidate("R", 900)];
  const result = recommendDay({ ...base, goal: { ...goal, dailyMinutes: 240 }, candidates, cfSolved: new Set(["S"]), history: [{ id: 1, problemKey: "R", day: "2026-10-12", rating: 900, status: "completed", outcome: "unsolved",
    independent: false, hintUsed: false, editorialUsed: false, plannedMinutes: 30, thinkingBudgetMinutes: 20, thinkingMs: 0, implementationMs: 0, pausedMs: 0,
    observation: null, firstObservationAt: null, firstObservationThinkingMs: null, priority: 1 }], ranker });
  assert.equal(result.currentBand, 900, "the stored band is the skill band (R16)");
  assert.deepEqual(seen[0], ["A", "B", "C", "D"], "no band window; out-of-range, CF-solved and recently assigned problems are excluded");
  assert.deepEqual(result.assignments.map(a => [a.problemKey, a.strategy, a.reason]), [["A", "skill", "growth pick"], ["B", "skill", "speed pick"], ["C", "skill", "weakness pick"]]);
});

test("skill mode: an empty stretch band falls back to the rules ranking, labeled; rules mode has no strategy fields", () => {
  const candidates = [candidate("A", 1200), candidate("B", 1250), candidate("C", 1290)];
  const fallback = recommendDay({ ...base, candidates, ranker: { band: 1200, pick: () => null } });
  assert(fallback.assignments.length > 0);
  assert(fallback.assignments.every(a => a.strategy === "rules" && a.reason === NO_STRETCH_REASON));
  const rules = recommendDay({ ...base, candidates });
  assert(rules.assignments.every(a => !("strategy" in a) && !("reason" in a)));
});

test("stretchRanker: picks inside 0.4-0.7 on the Codeforces scale, per purpose, then widens, then gives up", () => {
  const ranker = stretchRanker(newState(), priors, 900, 1400);
  const pool = [800, 850, 900, 950, 1000, 1050, 1100, 1300, 2000].map(r => candidate(`p${r}`, r, ["math"]));
  const growth = ranker.pick("growth", pool)!, speed = ranker.pick("speed", pool)!;
  for (const pick of [growth, speed]) { const chance = eloProbability(900, pick.item.rating); assert(chance >= 0.4 && chance <= 0.7, `${pick.item.key} ${chance}`); }
  assert(growth.item.rating > speed.item.rating, "growth aims harder than speed");
  assert.match(growth.reason, /^math skill 900 \(estimated from your rating and similar students\) vs problem \d+: \d+% Codeforces-scale chance$/);
  assert.equal(ranker.pick("growth", [candidate("w", 1030)])!.item.key, "w", "0.3-0.8 when nothing is in 0.4-0.7 (900 vs 1030 is 32%)");
  assert.equal(ranker.pick("growth", [candidate("x", 2000), candidate("y", 300)]), null);
  assert.equal(ranker.band, 900);
  // A verified analysis wins a close call inside the band, but never pulls a pick out of it.
  const close = [candidate("near", 925, ["math"]), { ...candidate("verified", 950, ["math"]), verifiedAnalysis: true }];
  assert.equal(ranker.pick("growth", close)!.item.key, "verified");
  assert.equal(ranker.pick("growth", [candidate("in", 950, ["math"]), { ...candidate("out", 1300, ["math"]), verifiedAnalysis: true }])!.item.key, "in");
});

test("skillAttempts: training outcomes replace the Codeforces attempt; only an independent solve counts as solved", () => {
  const at = (s: string) => new Date(s);
  const attempts = skillAttempts({
    submissions: [
      { problemKey: "c:1:A", verdict: "WRONG_ANSWER", createdAt: at("2026-01-01T00:00:00Z"), problemRating: 1000 },
      { problemKey: "c:1:B", verdict: "OK", createdAt: at("2026-02-01T00:00:00Z"), problemRating: 1100 },
      { problemKey: "c:1:C", verdict: "OK", createdAt: at("2026-02-02T00:00:00Z"), problemRating: null },
    ],
    training: [
      { problemKey: "c:1:A", rating: 1000, outcome: "solved", independent: false, hintUsed: true, editorialUsed: false, finishedAt: at("2026-03-01T00:00:00Z") },
      { problemKey: "c:1:D", rating: 1200, outcome: "unfinished", independent: null, hintUsed: false, editorialUsed: false, finishedAt: at("2026-03-02T00:00:00Z") },
    ],
    changes: [{ at: Date.parse("2026-01-15T00:00:00Z") / 1000, rating: 950 }],
    tags: new Map([["c:1:B", ["dp"]]]),
  });
  assert.deepEqual(attempts.map(a => [a.problemRating, a.solved, a.rating, a.tags]), [[1100, true, 950, ["dp"]], [1000, false, 950, []]]);
});

test("recommender flag: split is stable per user, skill needs priors, and the committed priors are valid", () => {
  assert.equal(strategyFor(7, "rules"), "rules");
  assert.equal(strategyFor(7, "skill"), "skill");
  const split = Array.from({ length: 40 }, (_, i) => strategyFor(i + 1, "split"));
  assert(split.includes("skill") && split.includes("rules"));
  assert.deepEqual(split, Array.from({ length: 40 }, (_, i) => strategyFor(i + 1, "split")));
  assert.throws(() => createTrainingService({} as never, {} as never, undefined, { recommender: "skill", priors: null }), /needs priors/);
  assert.throws(() => parsePriors({ ...NEUTRAL_PRIORS, b: Number.NaN }), /Invalid skill priors/);
  const committed = loadSkillPriors();
  assert(committed.residualRate > 0 && Object.keys(committed.tags).length > 0);
});

test("planToday in skill mode: an unrated beginner gets labeled stretch picks near 800-1000", async () => {
  const fixture = await testDatabase();
  try {
    const { db, pool } = fixture.database;
    const [user] = await db.insert(users).values({ username: "beginner", name: "B", email: "beginner@example.invalid", passwordHash: "unused" }).returning();
    await db.insert(cfProfiles).values({ userId: user.id, handle: "Newbie", handleLower: "newbie", active: true, rating: null });
    const ratings = [800, 900, 1000, 1100, 1400, 1800, 2400];
    await db.insert(cfProblems).values(ratings.flatMap(rating => ["A", "B"].map(index => ({ key: `c:${rating}:${index}`, contestId: rating, index,
      name: `P${rating}${index}`, type: "PROGRAMMING", rating, tags: index === "A" ? ["math"] : ["greedy"],
      url: `https://codeforces.com/problemset/problem/${rating}/${index}`, inProblemset: true }))));
    const service = createTrainingService(db, pool, () => new Date("2026-10-13T04:00:00Z"), { recommender: "skill", priors: loadSkillPriors() });
    await service.setGoal(user.id, goal);
    const plan = await service.planToday(user.id);
    assert.equal(plan.recommender, "skill");
    assert.equal(plan.today?.band, 800);
    assert.equal(plan.progress?.currentTrainingBand, 800, "the dashboard milestone shows the same skill band");
    const picks = plan.today!.assignments;
    assert(picks.length > 0);
    for (const pick of picks) {
      assert.equal(pick.strategy, "skill");
      assert.match(pick.reason ?? "", /Codeforces-scale chance$/);
      assert(pick.rating >= 800 && pick.rating <= 1000, `${pick.problemKey} at ${pick.rating}`);
    }
  } finally { await fixture.close(); }
});
