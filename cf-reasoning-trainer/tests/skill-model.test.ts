import assert from "node:assert/strict";
import { test } from "node:test";
import { NEUTRAL_PRIORS, eloProbability, explain, fitStudent, newState, predict, ratingAt, skillFor, toAttempts, TOPIC_WEIGHT, topicLevel, update, weakestTag,
  type Priors, type SkillAttempt } from "../server/training/skill-model";

const priors: Priors = { ...NEUTRAL_PRIORS, residualRate: 40, tagRate: 120, shrink: 5, tags: { dp: { "1200": -50 } } };
const day = 86_400;

test("toAttempts: one attempt per problem, dated by the first counted submission, solved within 30 days", () => {
  const attempts = toAttempts([
    { problemKey: "c:1:A", verdict: "COMPILATION_ERROR", at: 10, rating: 1000, problemRating: 900 },
    { problemKey: "c:1:A", verdict: "WRONG_ANSWER", at: 20, rating: 1010, problemRating: 900 },
    { problemKey: "c:1:A", verdict: "WRONG_ANSWER", at: 30, rating: 1010, problemRating: 900 },
    { problemKey: "c:1:A", verdict: "OK", at: 40, rating: 1010, problemRating: 900 },
    { problemKey: "c:1:B", verdict: "WRONG_ANSWER", at: 5, rating: 1000, problemRating: null },
    { problemKey: "c:1:B", verdict: "OK", at: 5 + 31 * day, rating: 1000, problemRating: 1100 },
    { problemKey: "c:1:C", verdict: "SKIPPED", at: 7, rating: 1000, problemRating: 800 },
  ]);
  assert.deepEqual(attempts, [
    { problemKey: "c:1:B", at: 5, solved: false, rating: 1000, problemRating: 1100 },
    { problemKey: "c:1:A", at: 20, solved: true, rating: 1010, problemRating: 900 },
  ]);
});

test("a fresh student's skill is their rating, so predictions equal the rating-only baseline", () => {
  const state = newState();
  assert.equal(skillFor(state, NEUTRAL_PRIORS, 1300, ["dp", "math"]), 1300);
  assert.equal(predict(state, NEUTRAL_PRIORS, 1300, 1300, []), 1 / (1 + Math.exp(-NEUTRAL_PRIORS.a)));
  assert.equal(eloProbability(1500, 1500), 0.5);
});

test("solves raise and failures lower the tag skill; untagged problems move only the overall skill", () => {
  const up = newState(), down = newState();
  update(up, priors, 1200, 1600, ["dp"], true);
  update(down, priors, 1200, 1600, ["dp"], false);
  assert(skillFor(up, priors, 1200, ["dp"]) > skillFor(newState(), priors, 1200, ["dp"]));
  assert(skillFor(down, priors, 1200, ["dp"]) < skillFor(newState(), priors, 1200, ["dp"]));
  const plain = newState();
  update(plain, priors, 1200, 1600, [], false);
  assert.equal(plain.tags.size, 0);
  assert(plain.residual < 0);
});

test("shrinkage: one attempt moves a tag offset less than twenty identical attempts, toward the prior", () => {
  const one = newState(), many = newState();
  update(one, priors, 1200, 1200, ["graphs"], false);
  for (let i = 0; i < 20; i++) update(many, priors, 1200, 1200, ["graphs"], false);
  const shift = (state: ReturnType<typeof newState>) => skillFor(state, priors, 1200, ["graphs"]) - (1200 + state.residual);
  assert(Math.abs(shift(one)) < Math.abs(shift(many)));
  assert.equal(skillFor(newState(), priors, 1250, ["dp"]), 1250 - 50, "prior offset for (dp, 1200 bucket)");
});

test("a multi-tag problem uses the mean tag offset, and the weakest tag drives the reason", () => {
  const state = newState();
  state.tags.set("math", { learned: 100, n: 5 }); // offset = 5/10 * 100 = 50
  state.tags.set("dp", { learned: -100, n: 5 }); // offset = -50 + 5/10 * -100 = -100
  assert.equal(skillFor(state, priors, 1200, ["math", "dp"]), 1200 + (50 - 100) / 2);
  assert.equal(weakestTag(state, priors, 1200, ["math", "dp"]), "dp");
  const reason = explain(state, priors, 1200, { rating: 1300, tags: ["math", "dp"] });
  assert.equal(reason, `dp skill 1100 (from 5 attempts) vs problem 1300: ${Math.round(100 * eloProbability(1175, 1300))}% Codeforces-scale chance`);
  assert.match(explain(newState(), priors, 1200, { rating: 1200, tags: ["greedy"] }), /^greedy skill 1200 \(estimated from your rating and similar students\) vs problem 1200: 50% /);
  assert.match(explain(newState(), priors, 1000, { rating: 1000, tags: [] }), /^Overall skill 1000 vs problem 1000: 50% /);
});

test("fitStudent replays in time order, and ratingAt anchors to the latest rating change", () => {
  const attempts: SkillAttempt[] = [
    { at: 30, solved: true, rating: 1200, problemRating: 1500, tags: ["dp"] },
    { at: 10, solved: false, rating: 1200, problemRating: 1000, tags: ["dp"] },
  ];
  const fitted = fitStudent(attempts, priors);
  const manual = newState();
  update(manual, priors, 1200, 1000, ["dp"], false); update(manual, priors, 1200, 1500, ["dp"], true);
  assert.deepEqual(fitted, manual);
  const changes = [{ at: 100, rating: 900 }, { at: 300, rating: 1150 }];
  assert.deepEqual([ratingAt(changes, 50), ratingAt(changes, 100), ratingAt(changes, 299), ratingAt(changes, 400)], [800, 900, 900, 1150]);
});

test("topic levels follow the rating: the personal total is ignored and a topic moves them only a little", () => {
  const state = newState(); state.residual = 700;
  state.tags.set("math", { learned: 100, n: 5 }); state.tags.set("dp", { learned: -100, n: 5 });
  assert.equal(topicLevel(state, priors, 1200, []), 1200);
  assert.equal(topicLevel(state, priors, 1200, ["dp"]), 1200 - TOPIC_WEIGHT * 100);
  assert(topicLevel(state, priors, 1200, ["dp"]) < topicLevel(state, priors, 1200, ["math"]), "the order of topics is kept");
});
