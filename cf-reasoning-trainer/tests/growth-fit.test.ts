// T2: the habit measurements, and that the model finds a known effect and does not invent one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, habits, HABITS, parsePractice, rowsFor, type Row, type Seen, type Submission } from "../script/growth-fit";
import { STUDY } from "../script/practice-history";
import { random, type History } from "../script/target-fit";

const DAY = 86_400, T = STUDY.from, END = T + 1440 * DAY;

test("habits: distinct practice problems in the window, difficulty shares, upsolving, topics", () => {
  const subs = parsePractice([
    `${T + 9 * DAY},c:9:A,1300,PRACTICE,OK`, // outside the window
    `${T + 3 * DAY},c:1:C,1650,PRACTICE,WRONG_ANSWER`,
    `${T + 2 * DAY},c:1:B,1300,PRACTICE,OK`, `${T + 2 * DAY - 5},c:1:B,1300,PRACTICE,WRONG_ANSWER`,
    `${T + 2 * DAY - 9},c:1:A,1000,PRACTICE,OK`, // already solved in the contest: not upsolving
    `${T + DAY},c:7:A,,VIRTUAL,OK`, `${T + 5},c:5:A,,PRACTICE,OK`,
    `${T - DAY},c:1:A,1000,CONTESTANT,OK`].join("\n"))!;
  const h = habits(subs, { points: [{ at: T - DAY, rating: 1200 }, { at: T + DAY, rating: 1250 }] }, T, T + 5 * DAY, 1200, new Map([["c:1:B", ["dp", "math"]], ["c:1:C", ["dp"]], ["c:9:A", ["trees"]]]));
  assert.deepEqual(h, { problems: 4, activeDays: 4, contests: 1, virtual: 1, rated: 3, below: 1 / 3, near: 1 / 3, stretch: 0, hard: 1 / 3, solved: 3 / 4, upsolved: 1, topics: 2 });
  assert.equal(parsePractice("missing"), null); assert.deepEqual(parsePractice(""), []);
});

/** Users with a contest every 30 days. Practice volume differs by period; `effect` is the true gain per log problem. */
function simulate(count: number, effect: number): { rows: Row[]; seen: Seen[] } {
  const rng = random(5), rows: Row[] = [], seen: Seen[] = [], noise = () => (rng() + rng() + rng() - 1.5) * 60;
  for (let u = 0; u < count; u++) {
    const drive = rng(), subs: Submission[] = [], gains: number[] = [];
    for (let w = -1; w < 17; w++) {
      const n = Math.floor(40 * rng() * (0.3 + drive)); gains.push(effect * Math.log1p(n));
      for (let i = 0; i < n; i++) subs.push({ at: T + (w * 90 + 1 + 88 * i / n) * DAY, key: `c:${w + 5}:${i}`, contest: String(w + 5), rating: 1200 + 100 * Math.floor(rng() * 6), type: "PRACTICE", ok: rng() < 0.6 });
    }
    // Practice in one period shows up in the next period's contests; the level itself does not drift.
    const base = 1100 + 300 * rng(), points = Array.from({ length: 52 }, (_, i) => { const day = -80 + i * 30, w = Math.floor(day / 90); return { at: T + day * DAY, rating: Math.round(base + (gains[w] ?? 0) + noise()) }; });
    const h: History = { id: String(u), points, contestsBefore: 6, holdout: u % 5 === 0 };
    const out = rowsFor(u, h, subs, 1, new Map(), END); rows.push(...out.rows); seen.push(...out.seen);
  }
  return { rows, seen };
}

test("a real practice effect is found, within users too", () => {
  const { rows, seen } = simulate(300, 40), result = evaluate(rows, seen, T + 900 * DAY), problems = result.effects.habits[0];
  assert.match(problems.name, /together/); assert.equal(result.effects.habits.length, HABITS.length + 1);
  assert.ok(result.tests.unseen.amount.interval[0] > 0 && result.tests.later.amount.interval[0] > 0, "amount improves the prediction");
  assert.ok(result.tests.unseen.part2, "beats the simple guesses");
  assert.equal(problems.pass, true, `within ${problems.within}, interval ${problems.withinInterval}`);
});

test("no effect: nothing passes when practice does nothing", () => {
  const { rows, seen } = simulate(300, 0), result = evaluate(rows, seen, T + 900 * DAY);
  assert.equal(result.tests.unseen.part1, false); assert.equal(result.tests.later.part1, false);
  assert.deepEqual(result.effects.habits.filter(h => h.pass).map(h => h.name), []);
  assert.equal(result.staying.reduce((s, l) => s + l.n, 0), seen.length);
});
