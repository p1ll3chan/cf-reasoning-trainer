import { test } from "node:test";
import assert from "node:assert/strict";
import { commitWeight, typedWeight } from "../client/src/lib/debrief-weight";

// The debrief's concept weight box (browser check 2026-11-30): clamping on every keystroke
// made a cleared box snap to 1, so typing 50 produced 150, capped to 100.
test("typing a new weight into a cleared box keeps what was typed", () => {
  let draft = "80"; let weight = 80;
  for (const raw of ["", "5", "50"]) { const next = typedWeight(raw, weight); draft = next.draft; weight = next.weight; }
  assert.deepEqual([draft, weight], ["50", 50]);
});

test("a weight is committed within 1-100 when the box loses focus", () => {
  assert.equal(commitWeight("", 80), 80, "an emptied box keeps the last valid weight");
  assert.equal(commitWeight("0", 80), 1);
  assert.equal(commitWeight("250", 80), 100);
  assert.equal(commitWeight("37.6", 80), 38);
  assert.equal(commitWeight("abc", 80), 80);
});

test("only valid in-range typing changes the stored weight", () => {
  assert.deepEqual(typedWeight("", 80), { draft: "", weight: 80 });
  assert.deepEqual(typedWeight("150", 80), { draft: "150", weight: 80 });
  assert.deepEqual(typedWeight("42", 80), { draft: "42", weight: 42 });
});
