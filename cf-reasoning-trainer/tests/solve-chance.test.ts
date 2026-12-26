// The solve-chance check: which contest problems count, and that it finds a known curve and doesn't invent one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { contestRows, curveChance, evaluate, fitCurve, type Contest, type Row, type Sub } from "../script/solve-chance";
import { STUDY } from "../script/practice-history";
import { random } from "../script/target-fit";
import { NEUTRAL_PRIORS } from "../server/training/skill-model";

const DAY = 86_400, T = STUDY.from, CUTOFF = T + 900 * DAY;
const sub = (at: number, problemKey: string, verdict: string, type = "CONTESTANT", problemRating = 1200): Sub => ({ at, problemKey, verdict, type, rating: null, problemRating });

test("rows: untried problems count as unsolved; practice, newcomers and uncounted contests don't", () => {
  const contests: Contest[] = [{ id: "1", at: T + DAY, before: 1200, after: 1250 }, { id: "2", at: T + 9 * DAY, before: 1250, after: 1240 }, { id: "3", at: T + 20 * DAY, before: 1950, after: 1960 }];
  const problems = new Map(["1", "2", "3"].map(id => [id, [{ key: `c:${id}:A`, rating: 800, tags: ["math"] }, { key: `c:${id}:B`, rating: 1300, tags: ["dp"] }, { key: `c:${id}:C`, rating: 1700, tags: [] }]]));
  const subs = [sub(T + DAY - 50, "c:1:A", "OK"), sub(T + DAY - 40, "c:1:B", "WRONG_ANSWER"), sub(T + 2 * DAY, "c:1:B", "OK", "PRACTICE"), // solved only afterwards
    sub(T + 9 * DAY - 9, "c:2:A", "OK", "VIRTUAL"), sub(T + 20 * DAY - 9, "c:3:A", "OK")]; // not an official entry; rating too high
  const rows = contestRows(0, false, contests, 6, subs, problems, NEUTRAL_PRIORS);
  assert.deepEqual(rows.map(r => [r.gap, r.skillGap, r.solved]), [[400, 400, true], [-100, -100, false], [-500, -500, false]]);
  assert.equal(contestRows(0, false, contests, 0, subs, problems, NEUTRAL_PRIORS).length, 0);
});

test("the skill gap uses only what came before the contest", () => {
  const contests: Contest[] = [{ id: "1", at: T + 9 * DAY, before: 1200, after: 1250 }], problems = new Map([["1", [{ key: "c:1:A", rating: 1200, tags: [] }]]]);
  const priors = { ...NEUTRAL_PRIORS, residualRate: 160 }, entry = sub(T + 9 * DAY - 9, "c:1:A", "OK");
  const gap = (extra: Sub[]) => contestRows(0, false, contests, 6, [entry, ...extra], problems, priors)[0].skillGap;
  assert.equal(gap([]), 0);
  assert(gap([sub(T, "c:9:A", "WRONG_ANSWER", "PRACTICE")]) < 0);
  assert.equal(gap([sub(T + 9 * DAY - 8, "c:9:A", "WRONG_ANSWER", "PRACTICE")]), 0);
});

/** People entering a contest every 30 days, solving by a known curve. */
function simulate(a: number, b: number): Row[] {
  const rng = random(3), rows: Row[] = [];
  for (let user = 0; user < 1500; user++) for (let c = 0; c < 45; c++) {
    const rating = 800 + Math.floor(rng() * 1100), problem = 800 + 100 * Math.floor(rng() * 14), gap = rating - problem;
    rows.push({ user, at: T + c * 30 * DAY, holdout: user % 5 === 0, rating, problem, gap, skillGap: gap, topicGap: gap, solved: rng() < curveChance({ a, b }, gap) });
  }
  return rows;
}

test("a real difference is found and passes", () => {
  const rows = simulate(0.4, 2.5), curve = fitCurve(rows, r => r.gap), out = evaluate(rows, CUTOFF);
  assert(Math.abs(curve.a - 0.4) < 0.05 && Math.abs(curve.b - 2.5) < 0.1, JSON.stringify(curve));
  assert.equal(out.passed, true, JSON.stringify(out.skill));
});

test("a few extreme gaps don't stop the fit", () => {
  const rows = simulate(0.4, 2.5).map((r, i) => i % 200 ? r : { ...r, gap: 4300, solved: false }), curve = fitCurve(rows, r => r.gap);
  assert(Number.isFinite(curve.a) && curve.b > 0 && curve.b < 2.5, JSON.stringify(curve));
});

test("when the current formula is right, the check says it isn't worth changing", () => {
  const out = evaluate(simulate(0, Math.LN10), CUTOFF);
  assert.equal(out.passed, false);
  assert.equal(out.skill.unseen.pass.worthChanging, false);
});
