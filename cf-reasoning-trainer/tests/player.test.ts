// U1 dashboard rules (D51 next action, D56 rank colours) as pure functions.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextAction, rankOf, ratingSummary } from "../client/src/lib/player";
import type { CfProfile } from "../client/src/lib/codeforces";
import type { TrainingAssignment, TrainingOverview } from "../client/src/lib/training";

const profile = { handle: "Sam", rating: 1050, lastError: null } as unknown as CfProfile;
const goal = { targetRating: 1400, deadline: "2027-03-01", dailyMinutes: 60, trainingDays: [1, 3, 5], intensity: "standard", focus: "balanced", progression: "adaptive", timeZone: "UTC" } as const;
const task = (id: number, status: string, name = `P${id}`) => ({ id, status, name, rating: 1100, plannedMinutes: 40 }) as unknown as TrainingAssignment;
const overview = (today: Partial<NonNullable<TrainingOverview["today"]>> | null, withGoal = true) =>
  ({ goal: withGoal ? goal : null, today: today && { day: "2026-12-21", capacityMinutes: 60, generated: true, assignments: [], ...today } }) as unknown as TrainingOverview;

test("nextAction: the first matching rule wins (D51)", () => {
  assert.equal(nextAction(null, undefined, null).kind, "connect");
  assert.equal(nextAction({ ...profile, lastError: "sync_failed" } as CfProfile, overview({}), null).kind, "retry-sync");
  assert.equal(nextAction(profile, overview(null, false), null).kind, "set-goal");
  assert.equal(nextAction(profile, overview({ generated: false }), null).kind, "plan");
  assert.equal(nextAction(profile, overview({ assignments: [] }), "dp").kind, "empty", "an empty plan never claims the day is done");
  const running = nextAction(profile, overview({ assignments: [task(1, "completed"), task(2, "paused_thinking", "Quests"), task(3, "pending")] }), null);
  assert.deepEqual([running.kind, running.label], ["resume", "Resume Quests"]);
  const start = nextAction(profile, overview({ assignments: [task(1, "completed"), task(3, "pending", "Maximum Rounding")] }), null);
  assert.deepEqual([start.kind, start.label, start.detail], ["start", "Start Maximum Rounding", "1100 · 40 min"]);
  const done = nextAction(profile, overview({ assignments: [task(1, "completed"), task(4, "postponed")] }), "dp");
  assert.deepEqual([done.kind, done.detail], ["done", "Extra: a dp problem"]);
});

test("nextAction: a rest day names the next training day, before asking to plan", () => {
  // 2026-12-21 is a Monday; with Mon/Wed/Fri training, a rest day shows "Back Wednesday".
  const rest = nextAction(profile, overview({ capacityMinutes: 0, generated: false }), null);
  assert.deepEqual([rest.kind, rest.detail], ["rest", "Back Wednesday."]);
});

test("rankOf follows Codeforces thresholds; ratingSummary describes the trend (D56, D58)", () => {
  assert.deepEqual([1199, 1200, 1399, 1400, 1600, 1900, 2100, 2400, 3000].map(r => rankOf(r).name),
    ["Newbie", "Pupil", "Pupil", "Specialist", "Expert", "Candidate Master", "Master", "Grandmaster", "Legendary Grandmaster"]);
  assert.equal(rankOf(null).name, "Unrated");
  assert.equal(ratingSummary([]), "No rated contests yet");
  assert.equal(ratingSummary([{ newRating: 980 }, { newRating: 1050 }]), "Rating 1050, up 70 over 2 contests");
});
