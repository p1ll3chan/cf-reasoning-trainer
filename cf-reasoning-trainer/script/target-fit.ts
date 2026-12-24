// Fit and test the T1 time-to-target model on the contest lists from rating-history.ts.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { CORRECTION_COUNT, correctionFeatures, FEATURE_COUNT, features, hazardChance, logit, MAX_GAP, MAX_STEPS, reachChance, type Fitted, STEP_DAYS, targetState, type RatingPoint, type TargetState } from "../server/training/target-model";
import { auc, logLoss } from "./metrics";

const DAY = 86_400;
export type History = { id: string; points: RatingPoint[]; contestsBefore: number; holdout: boolean };

/** One history per hashed handle, oldest first. A first contest with a rating already set means earlier, unseen contests. */
export async function loadHistories(dir: string): Promise<{ users: History[]; rows: number; contests: number }> {
  const files = (await readdir(dir)).filter(f => f.endsWith(".csv.gz"));
  const contests: { at: number; text: string }[] = [];
  for (const file of files) {
    const text = gunzipSync(await readFile(path.join(dir, file))).toString("latin1");
    if (text) contests.push({ at: Number(text.split(",", 2)[1]), text });
  }
  contests.sort((a, b) => a.at - b.at);
  const byUser = new Map<string, History>();
  let rows = 0;
  for (const contest of contests) for (const line of contest.text.split("\n")) {
    const [user, at, before, after] = line.split(",");
    // The hash is uniform, so its first byte gives a stable 20% of users for the holdout.
    let h = byUser.get(user);
    if (!h) byUser.set(user, h = { id: user, points: [], contestsBefore: Number(before) === 0 ? 0 : 6, holdout: parseInt(user.slice(0, 2), 16) % 5 === 0 });
    h.points.push({ at: Number(at), rating: Number(after) }); rows++;
  }
  for (const h of byUser.values()) h.points.sort((a, b) => a.at - b.at);
  return { users: [...byUser.values()], rows, contests: contests.length };
}

/** Deterministic PRNG, so a rerun gives the same sample and weights. */
export function random(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export type Example = { user: number; state: TargetState; target: number; at: number; /** seconds until the target was first touched, or Infinity */ reach: number; trend: number | null };
/** Quarterly snapshots of recently active users, each with one random round target up to 800 points above. */
export function snapshots(users: readonly History[], holdout: boolean, from: number, to: number, keep: number, seed: number): Example[] {
  const rng = random(seed), out: Example[] = [];
  users.forEach((h, user) => {
    if (h.holdout !== holdout) return;
    for (let at = from; at < to; at += 91 * DAY) {
      if (rng() >= keep) continue;
      const state = targetState(h.points, at, h.contestsBefore);
      if (!state) continue;
      const low = Math.max(800, (Math.floor(state.rating / 100) + 1) * 100), high = Math.floor((state.rating + MAX_GAP) / 100) * 100;
      if (low > high) continue;
      const target = low + 100 * Math.floor(rng() * ((high - low) / 100 + 1));
      const hit = h.points.find(p => p.at > at && p.rating >= target);
      out.push({ user, state, target, at, reach: hit ? hit.at - at : Infinity, trend: null });
    }
  });
  return out;
}

/** Least-squares line through a rating history: the progress page's old projection, kept as a baseline to beat. */
export function ratingTrend(points: Array<{ at: Date; rating: number }>) {
  if (points.length < 2) return null;
  const xs = points.map(p => p.at.getTime() / 86_400_000), ys = points.map(p => p.rating);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  if (den === 0) return null;
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / den;
  const residual = Math.sqrt(ys.reduce((s, y, i) => s + (y - (my + slope * (xs[i] - mx))) ** 2, 0) / Math.max(1, ys.length - 2));
  return { slope, residual };
}

/** Straight line through the last 180 days (or all contests when under three), as the progress page used to show. */
export function trendAt(h: History, at: number, rating: number, days: number): number | null {
  const past = h.points.filter(p => p.at <= at), recent = past.filter(p => p.at >= at - 180 * DAY);
  const line = ratingTrend((recent.length >= 3 ? recent : past).map(p => ({ at: new Date(p.at * 1000), rating: p.rating })));
  return line ? rating + line.slope * days : null;
}

/** Newton's method for the hazard; nothing after `end` is seen. `use` limits it to some features (baselines). */
export function fitHazard(examples: readonly Example[], end: number, use: readonly number[] = [...Array(FEATURE_COUNT).keys()], log = (_: string) => {}): number[] {
  const m = use.length, x = new Float64Array(FEATURE_COUNT), v = new Float64Array(m);
  const w = new Float64Array(FEATURE_COUNT); w[use[0]] = -4;
  for (let iter = 0; iter < 30; iter++) {
    const g = new Float64Array(m), H = Array.from({ length: m }, () => new Float64Array(m));
    let loss = 0, n = 0;
    for (const e of examples) {
      const step = Math.floor(e.reach / (STEP_DAYS * DAY)) + 1;
      const seen = Math.min(MAX_STEPS, Math.floor((end - e.at) / (STEP_DAYS * DAY)));
      for (let k = 1; k <= Math.min(seen, step); k++) {
        features(x, e.state, e.target, k);
        let z = 0; for (let i = 0; i < m; i++) { v[i] = x[use[i]]; z += w[use[i]] * v[i]; }
        const p = 1 / (1 + Math.exp(-z)), y = k === step ? 1 : 0, q = p * (1 - p);
        loss -= y ? Math.log(Math.max(p, 1e-12)) : Math.log(Math.max(1 - p, 1e-12)); n++;
        for (let i = 0; i < m; i++) { g[i] += (y - p) * v[i]; const row = H[i], qv = q * v[i]; for (let j = 0; j <= i; j++) row[j] += qv * v[j]; }
      }
    }
    // Small ridge keeps correlated features stable.
    for (let i = 0; i < m; i++) { H[i][i] += 1; if (i) g[i] -= w[use[i]]; for (let j = i + 1; j < m; j++) H[i][j] = H[j][i]; }
    const d = solve(H, g), scale = Math.min(1, 3 / Math.max(...d.map(Math.abs)));
    for (let i = 0; i < m; i++) w[use[i]] += d[i] * scale;
    log(`iteration ${iter + 1}: loss ${(loss / n).toFixed(6)} over ${n} steps`);
    if (Math.max(...d.map(Math.abs)) < 1e-6) break;
  }
  return [...w];
}
function solve(A: Float64Array[], b: Float64Array): number[] {
  const n = b.length, a = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = c + 1; r < n; r++) { const f = a[r][c] / a[c][c]; for (let k = c; k <= n; k++) a[r][k] -= f * a[c][k]; }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) { let s = a[r][n]; for (let k = r + 1; k < n; k++) s -= a[r][k] * x[k]; x[r] = s / a[r][r]; }
  return x;
}

/** Fit the correction on the same training examples, at every horizon whose outcome is known by `end`. */
export function fitCorrection(examples: readonly Example[], weights: number[], end: number): number[] {
  const m = CORRECTION_COUNT, rows: { x: number[]; y: number }[] = [];
  for (const e of examples) for (const days of HORIZONS) if (e.at + days * DAY <= end)
    rows.push({ x: correctionFeatures(e.state, logit(hazardChance(weights, e.state, e.target, days))), y: e.reach <= days * DAY ? 1 : 0 });
  const w = new Array<number>(m).fill(0); w[m / 3] = 1;
  for (let iter = 0; iter < 25; iter++) {
    const g = new Float64Array(m), H = Array.from({ length: m }, () => new Float64Array(m));
    for (const { x, y } of rows) {
      let z = 0; for (let i = 0; i < m; i++) z += w[i] * x[i];
      const p = 1 / (1 + Math.exp(-z)), q = p * (1 - p);
      for (let i = 0; i < m; i++) { g[i] += (y - p) * x[i]; for (let j = 0; j <= i; j++) H[i][j] += q * x[i] * x[j]; }
    }
    for (let i = 0; i < m; i++) { H[i][i] += 1; g[i] -= w[i] - (i === m / 3 ? 1 : 0); for (let j = i + 1; j < m; j++) H[i][j] = H[j][i]; }
    const d = solve(H, g), scale = Math.min(1, 1 / Math.max(...d.map(Math.abs)));
    for (let i = 0; i < m; i++) w[i] += d[i] * scale;
    if (Math.max(...d.map(Math.abs)) < 1e-7) break;
  }
  return w;
}

/** Baseline: gap, time and current rating only. */
export const GAP_FEATURES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
export const HORIZONS = [30, 90, 180, 364];
/** The gate, fixed before the first evaluation (2026-12-24). */
export const GATE = { calibrationError: 0.02, worstBin: 0.05, minBin: 500 };

export function evaluateHorizon(users: readonly History[], examples: readonly Example[], model: Fitted, baseline: number[], days: number, end: number) {
  const set = examples.filter(e => e.at + days * DAY <= end);
  const y = Uint8Array.from(set, e => e.reach <= days * DAY ? 1 : 0);
  const pm = Float64Array.from(set, e => reachChance(model, e.state, e.target, days));
  const pb = Float64Array.from(set, e => hazardChance(baseline, e.state, e.target, days));
  const brier = (p: Float64Array, idx?: number[]) => { const at = idx ?? [...p.keys()]; return at.reduce((s, i) => s + (p[i] - y[i]) ** 2, 0) / at.length; };
  const bins = Array.from({ length: 10 }, (_, b) => {
    const idx = [...pm.keys()].filter(i => Math.min(9, Math.floor(pm[i] * 10)) === b);
    return { bin: `${b * 10}-${b * 10 + 10}%`, n: idx.length, predicted: idx.reduce((s, i) => s + pm[i], 0) / (idx.length || 1), actual: idx.reduce((s, i) => s + y[i], 0) / (idx.length || 1) };
  });
  const ece = bins.reduce((s, b) => s + b.n * Math.abs(b.predicted - b.actual), 0) / set.length;
  const worst = Math.max(...bins.filter(b => b.n >= GATE.minBin).map(b => Math.abs(b.predicted - b.actual)));
  // The straight line only exists with two contests: compare on those examples.
  const line = set.map(e => trendAt(users[e.user], e.at, e.state.rating, days));
  const has = line.flatMap((v, i) => v === null ? [] : [i]);
  const pick = (p: Float64Array) => Float64Array.from(has, i => p[i]), hy = Uint8Array.from(has, i => y[i]);
  const trend = { n: has.length, auc: auc(Float64Array.from(has, i => line[i]! - set[i].target), hy), brier: has.reduce((s, i) => s + ((line[i]! >= set[i].target ? 1 : 0) - y[i]) ** 2, 0) / has.length,
    modelAuc: auc(pick(pm), hy), modelBrier: brier(pm, has) };
  const m = { auc: auc(pm, y), logLoss: logLoss(pm, y), brier: brier(pm) }, b = { auc: auc(pb, y), logLoss: logLoss(pb, y), brier: brier(pb) };
  const pass = { beatsBaseline: m.auc > b.auc && m.logLoss < b.logLoss, beatsTrend: trend.modelAuc > trend.auc && trend.modelBrier < trend.brier, calibrated: ece <= GATE.calibrationError && worst <= GATE.worstBin };
  return { days, n: set.length, reached: y.reduce((s, v) => s + v, 0) / set.length, model: m, baseline: b, trend, ece, worst, bins, pass };
}
