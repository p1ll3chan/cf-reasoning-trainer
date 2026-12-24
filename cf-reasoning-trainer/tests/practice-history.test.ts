// T2: who enters the growth study, how they are sampled, and what is kept of a submission.
import { test } from "node:test";
import assert from "node:assert/strict";
import { coverContests, eligibleTimes, measured, pickUsers, STUDY, submissionLine } from "../script/practice-history";
import type { History } from "../script/target-fit";

const DAY = 86_400, END = STUDY.from + 400 * DAY;
const user = (id: string, days: number[], rating = 1200, contestsBefore = 6): History =>
  ({ id, holdout: false, contestsBefore, points: days.map(d => ({ at: STUDY.from + d * DAY, rating })) });

test("eligible snapshots: active, past the newcomer boost, in the rating range, outcome period complete", () => {
  assert.deepEqual(eligibleTimes(user("a", [-10]), END).map(t => (t - STUDY.from) / DAY), [0, 90], "inactive after 180 days");
  assert.deepEqual(eligibleTimes(user("a", [-10], 1200, 0), END), [], "one contest is a newcomer");
  assert.deepEqual(eligibleTimes(user("a", [-10], 1900), END), []);
  assert.deepEqual(eligibleTimes(user("a", [-10], 799), END), []);
  assert.deepEqual(eligibleTimes(user("a", [-10, 5]), STUDY.from + 179 * DAY), [], "the outcome period must be over");
});

test("a change is measured only by a contest after the practice period", () => {
  assert.equal(measured(user("a", [-10, 60]), STUDY.from), false);
  assert.equal(measured(user("a", [-10, 90]), STUDY.from), false);
  assert.equal(measured(user("a", [-10, 91]), STUDY.from), true);
  assert.equal(measured(user("a", [-10, 181]), STUDY.from), false);
});

test("sampling: people who stopped competing are included, weights add back to the population, order is stable", () => {
  const users = [...Array.from({ length: 300 }, (_, i) => user(`on${i}`, [-10, 100])), ...Array.from({ length: 700 }, (_, i) => user(`off${i}`, [-10])), user("new", [-10], 1200, 0)];
  const picked = pickUsers(users, 40, END);
  assert.equal(picked.filter(u => u.id.startsWith("on")).length, 30);
  assert.equal(picked.filter(u => u.id.startsWith("off")).length, 10);
  assert.equal(Math.round(picked.reduce((s, u) => s + u.weight, 0)), 1000);
  assert.deepEqual(pickUsers([...users].reverse(), 40, END), picked);
});

test("handle lookup covers everyone who can be found, in few contests", () => {
  const members = new Map([[1, ["a", "b"]], [2, ["b", "c", "d"]], [3, ["c"]]]);
  assert.deepEqual(coverContests(members, ["a", "b", "c", "d", "lost"]), [2, 1]);
});

test("a stored line has no handle and skips problems without a key", () => {
  const s = { creationTimeSeconds: 5, verdict: "OK", author: { participantType: "PRACTICE", members: [{ handle: "someone" }] }, problem: { contestId: 4, index: "A", rating: 800 } };
  assert.equal(submissionLine(s), "5,c:4:A,800,PRACTICE,OK");
  assert.equal(submissionLine({ ...s, problem: { index: "A" } }), null);
});
