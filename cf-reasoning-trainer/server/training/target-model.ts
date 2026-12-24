// T1 time-to-target model (docs/TARGET_TRACK_RESEARCH.md, M1): the chance that a Codeforces user
// reaches a target rating at least once within a number of days.
//
// Discrete-time survival: in each 14-day step the user reaches the target with probability
// σ(w · features), so the chance by a date is 1 − Π(1 − hazard) and can only grow with time.
// It describes what similar users did. It says nothing about what more practice would cause.

export const STEP_DAYS = 14;
export const MAX_STEPS = 26;
export const MAX_DAYS = STEP_DAYS * MAX_STEPS;
/** Longest period shown to students: calibration passed at 30, 90 and 180 days but not at 364 (docs/TARGET_MODEL_EVAL.md). */
export const SHOWN_DAYS = 180;
/** The model is fitted on users with a rated contest in the last 180 days and gaps up to 800. */
export const ACTIVE_DAYS = 180;
export const MAX_GAP = 800;

export type RatingPoint = { at: number /* unix seconds */; rating: number };
export type TargetState = { rating: number; contests: number; recent90: number; recent180: number; sinceDays: number; change90: number; change180: number; peak: number };

/** What the model knows at time `now`. `points` are ratings after each contest, oldest first; null when not recently active. */
export function targetState(points: readonly RatingPoint[], now: number, contestsBefore = 0): TargetState | null {
  let last = -1;
  for (let i = 0; i < points.length && points[i].at <= now; i++) last = i;
  if (last < 0) return null;
  const sinceDays = (now - points[last].at) / 86_400;
  if (sinceDays > ACTIVE_DAYS) return null;
  const rating = points[last].rating;
  let recent90 = 0, recent180 = 0, peak = rating, start90 = rating, start180 = rating;
  for (let i = last; i >= 0; i--) {
    const age = (now - points[i].at) / 86_400;
    if (points[i].rating > peak) peak = points[i].rating;
    // The change is measured from the first rating inside each window, so a new account's jump from 0 never counts.
    if (age <= 90) { recent90++; start90 = points[i].rating; }
    if (age <= 180) { recent180++; start180 = points[i].rating; }
  }
  return { rating, contests: contestsBefore + last + 1, recent90, recent180, sinceDays, change90: rating - start90, change180: rating - start180, peak };
}

export const FEATURE_COUNT = 43;
/** Write the hazard features for step k (1-based) into `x`. */
export function features(x: Float64Array, s: TargetState, target: number, k: number) {
  const g = (target - s.rating) / 100, r = (s.rating - 1200) / 400, lk = Math.log(k);
  const c90 = Math.log1p(s.recent90), c180 = Math.log1p(s.recent180), fresh = Math.max(0, 6 - s.contests) / 5;
  const clip = (n: number) => Math.max(-3, Math.min(3, n / 100));
  const below = Math.min(3, (s.peak - s.rating) / 100), since = Math.log1p(s.sinceDays) / 3;
  x[0] = 1; x[1] = g; x[2] = Math.sqrt(g); x[3] = lk; x[4] = 1 / k; x[5] = g * lk; x[6] = g / k; x[7] = g * g / k / 4;
  x[8] = r; x[9] = r * r; x[10] = g * r; x[11] = c90; x[12] = c180; x[13] = c90 * lk; x[14] = c180 * g; x[15] = since; x[16] = since * lk;
  x[17] = fresh; x[18] = fresh * g; x[19] = fresh * lk; x[20] = clip(s.change90); x[21] = clip(s.change180); x[22] = clip(s.change180) * lk;
  x[23] = below; x[24] = s.peak >= target ? 1 : 0; x[25] = r * fresh; x[26] = c180 * r;
  // Codeforces shows new accounts a reduced rating that is topped up over their first contests, so each of the first five behaves differently.
  for (let c = 1; c <= 5; c++) x[26 + c] = s.contests === c ? 1 : 0;
  const young = s.contests <= 5 ? 1 : 0, root = Math.sqrt(g), above = Math.min(5, Math.max(0, (target - s.peak) / 100));
  x[32] = young / k; x[33] = young * root; x[34] = root * lk; x[35] = root / k; x[36] = since * since; x[37] = since / k;
  x[38] = above; x[39] = Math.sqrt(above); x[40] = c90 * root; x[41] = clip(s.change90) / k; x[42] = c90 / k;
}

export type TargetModel = { version: 1; source: string; cutoff: string; weights: number[]; correction: number[] };
const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

// Some people quit for good, mostly newcomers and those idle for weeks, which step hazards alone
// overestimate. The correction bends the log-odds of the final chance by how likely that is.
const GROUPS = 5;
export const CORRECTION_COUNT = 3 * GROUPS;
const softplus = (z: number) => z > 30 ? z : Math.log1p(Math.exp(z));
function groups(s: TargetState): number[] { return [1, Math.log1p(s.sinceDays) / 3, s.contests === 1 ? 1 : 0, s.contests <= 5 ? 1 : 0, Math.log1p(s.recent90)]; }
export function correctionFeatures(s: TargetState, z: number): number[] { const g = groups(s), plus = softplus(z); return [...g, ...g.map(v => v * z), ...g.map(v => v * plus)]; }
export function logit(p: number) { const q = Math.min(1 - 1e-9, Math.max(1e-9, p)); return Math.log(q / (1 - q)); }

export type Fitted = Pick<TargetModel, "weights" | "correction">;
/** Chance of touching `target` at least once within `days` (capped at MAX_DAYS). */
export function reachChance(model: Fitted, s: TargetState, target: number, days: number): number {
  if (s.rating >= target) return 1;
  const z = logit(hazardChance(model.weights, s, target, days)), g = groups(s), c = model.correction;
  const part = (from: number) => g.reduce((sum, v, i) => sum + v * c[from + i], 0);
  // Slopes stay positive at both ends, so more time never lowers the chance.
  const slope = Math.max(0.02, part(GROUPS)), bend = Math.max(0.02 - slope, part(2 * GROUPS));
  return sigmoid(part(0) + slope * z + bend * softplus(z));
}

/** The step hazards alone, before the correction. */
export function hazardChance(weights: ArrayLike<number>, s: TargetState, target: number, days: number, x = new Float64Array(FEATURE_COUNT)): number {
  if (s.rating >= target) return 1;
  const steps = Math.min(days, MAX_DAYS) / STEP_DAYS;
  let logSurvival = 0;
  for (let k = 1; k < steps + 1; k++) {
    features(x, s, target, k);
    let z = 0; for (let i = 0; i < FEATURE_COUNT; i++) z += weights[i] * x[i];
    logSurvival += Math.log1p(-Math.min(1 - 1e-12, sigmoid(z))) * Math.min(1, steps - (k - 1));
  }
  return 1 - Math.exp(logSurvival);
}

export function parseTargetModel(value: unknown): TargetModel {
  const m = value as TargetModel;
  if (!m || m.version !== 1 || !Array.isArray(m.weights) || m.weights.length !== FEATURE_COUNT || !m.weights.every(Number.isFinite)
    || !Array.isArray(m.correction) || m.correction.length !== CORRECTION_COUNT || !m.correction.every(Number.isFinite)) throw new Error("Invalid target model file");
  return m;
}
