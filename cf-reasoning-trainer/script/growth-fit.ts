// Fit and test the T2 growth model. The rules and the gate are in docs/GROWTH_MODEL_EVAL.md.
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { targetState } from "../server/training/target-model";
import { eligibleTimes, measured, pickUsers, STUDY } from "./practice-history";
import { random, trendAt, type History } from "./target-fit";

const DAY = 86_400;
export type Submission = { at: number; key: string; contest: string; rating: number | null; type: string; ok: boolean };

/** Oldest first; null when the user could not be fetched. */
export function parsePractice(text: string): Submission[] | null {
  if (text === "missing") return null;
  return (text ? text.split("\n") : []).map(line => {
    const [at, key, rating, type, verdict] = line.split(",");
    return { at: Number(at), key, contest: key.split(":")[1], rating: rating ? Number(rating) : null, type, ok: verdict === "OK" };
  }).sort((a, b) => a.at - b.at);
}

export type Habits = { problems: number; activeDays: number; contests: number; virtual: number; rated: number; below: number; near: number; stretch: number; hard: number; solved: number; upsolved: number; topics: number };
/** What was practised in (from, to], for someone rated `rating` at the start. Shares are of the rated problems tried. */
export function habits(subs: readonly Submission[], h: Pick<History, "points">, from: number, to: number, rating: number, tags: ReadonlyMap<string, readonly string[]>): Habits {
  const tried = new Map<string, { rating: number | null; ok: boolean; contest: string }>(), days = new Set<number>(), virtual = new Set<string>(), topics = new Set<string>();
  const entered = new Set<string>(), solvedInContest = new Set<string>(), upsolved = new Set<string>();
  for (const s of subs) {
    if (s.at > to) break;
    const practice = s.type === "PRACTICE", inside = s.at > from;
    if (!practice) { entered.add(s.contest); if (s.ok) solvedInContest.add(s.key); if (inside && s.type === "VIRTUAL") virtual.add(s.contest); continue; }
    if (!inside) continue;
    days.add(Math.floor(s.at / DAY));
    const seen = tried.get(s.key);
    if (seen) seen.ok ||= s.ok; else tried.set(s.key, { rating: s.rating, ok: s.ok, contest: s.contest });
    if (s.ok && entered.has(s.contest) && !solvedInContest.has(s.key)) upsolved.add(s.key);
    for (const t of tags.get(s.key) ?? []) topics.add(t);
  }
  const all = [...tried.values()], gaps = all.flatMap(p => p.rating === null ? [] : [p.rating - rating]);
  const share = (lo: number, hi: number) => gaps.length ? gaps.filter(g => g >= lo && g < hi).length / gaps.length : 0;
  return { problems: all.length, activeDays: days.size, contests: h.points.filter(p => p.at > from && p.at <= to).length, virtual: virtual.size, rated: gaps.length,
    below: share(-Infinity, 0), near: share(0, 200), stretch: share(200, 400), hard: share(400, Infinity),
    solved: all.length ? all.filter(p => p.ok).length / all.length : 0, upsolved: upsolved.size, topics: topics.size };
}

export type Row = { user: number; at: number; holdout: boolean; x: number[]; y: number; trend: number; habits: Habits };
export type Seen = { user: number; weight: number; stayed: boolean; habits: Habits };

/** Habits the gate's part 3 looks at: how each enters the model, and whether it needs some practice to be defined. */
export const HABITS: { name: keyof Habits; of: (h: Habits) => number; needsPractice?: boolean }[] = [
  { name: "problems", of: h => Math.log1p(h.problems) }, { name: "activeDays", of: h => Math.log1p(h.activeDays) },
  { name: "contests", of: h => Math.log1p(h.contests) }, { name: "virtual", of: h => Math.log1p(h.virtual) },
  { name: "below", of: h => h.below, needsPractice: true }, { name: "stretch", of: h => h.stretch, needsPractice: true }, { name: "hard", of: h => h.hard, needsPractice: true },
  { name: "solved", of: h => h.solved, needsPractice: true }, { name: "upsolved", of: h => Math.log1p(h.upsolved) }, { name: "topics", of: h => Math.log1p(h.topics) },
];
const START = 14;
/** Feature columns of the nested models: starting point; plus amount; plus mix. */
export const MODELS = { A: START, B: START + 4, C: START + HABITS.length + 1 };

function vector(s: NonNullable<ReturnType<typeof targetState>>, before: Habits, during: Habits): number[] {
  const r = (s.rating - 1200) / 300;
  return [1, r, r * r, s.change90 / 100, s.change180 / 100, Math.log1p(s.contests), 1 / s.contests, s.sinceDays / 90, Math.log1p(s.recent90), Math.log1p(s.recent180), (s.peak - s.rating) / 100,
    Math.log1p(before.problems), Math.log1p(before.activeDays), Math.log1p(before.topics), ...HABITS.map(h => h.of(during)), during.rated ? 1 : 0];
}

export function rowsFor(user: number, h: History, subs: readonly Submission[], weight: number, tags: ReadonlyMap<string, readonly string[]>, end: number): { rows: Row[]; seen: Seen[] } {
  const rows: Row[] = [], seen: Seen[] = [];
  for (const at of eligibleTimes(h, end)) {
    const state = targetState(h.points, at, h.contestsBefore);
    if (!state) continue;
    const mid = at + STUDY.exposureDays * DAY, during = habits(subs, h, at, mid, state.rating, tags), stayed = measured(h, at);
    seen.push({ user, weight, stayed, habits: during });
    if (!stayed) continue;
    const last = h.points.filter(p => p.at <= mid + STUDY.outcomeDays * DAY).at(-1)!;
    const before = habits(subs, h, at - STUDY.exposureDays * DAY, at, state.rating, tags);
    // The outcome contest falls 90-180 days on; the trend line is read at the midpoint.
    rows.push({ user, at, holdout: h.holdout, x: vector(state, before, during), y: last.rating - state.rating, trend: (trendAt(h, at, state.rating, 135) ?? state.rating) - state.rating, habits: during });
  }
  return { rows, seen };
}

export async function loadStudy(users: readonly History[], dir: string, count: number, catalog: string, end: number) {
  const problems = (JSON.parse(await readFile(catalog, "utf8")) as { result: { problems: { contestId?: number; index: string; tags: string[] }[] } }).result.problems;
  const tags = new Map(problems.map(p => [`c:${p.contestId}:${p.index}`, p.tags.filter(t => t !== "*special")]));
  const byId = new Map(users.map(h => [h.id, h])), rows: Row[] = [], seen: Seen[] = [];
  let missing = 0, waiting = 0;
  for (const [i, { id, weight }] of pickUsers(users, count, end).entries()) {
    const file = path.join(dir, `${id}.csv.gz`);
    if (!existsSync(file)) { waiting++; continue; }
    const subs = parsePractice(gunzipSync(await readFile(file)).toString("latin1"));
    if (!subs) { missing++; continue; }
    const out = rowsFor(i, byId.get(id)!, subs, weight, tags, end);
    rows.push(...out.rows); seen.push(...out.seen);
  }
  return { rows, seen, missing, waiting };
}

/** Per-user normal equations, so resampling users only re-adds them. */
type Gram = { xx: Float64Array; xy: Float64Array };
function grams(rows: readonly { user: number; x: readonly number[]; y: number }[], m: number): Gram[] {
  const by = new Map<number, Gram>();
  for (const { user, x, y } of rows) {
    let g = by.get(user); if (!g) by.set(user, g = { xx: new Float64Array(m * m), xy: new Float64Array(m) });
    for (let i = 0; i < m; i++) { g.xy[i] += x[i] * y; for (let j = 0; j < m; j++) g.xx[i * m + j] += x[i] * x[j]; }
  }
  return [...by.values()];
}
/** Least squares with a tiny ridge that keeps empty columns solvable. */
function solve(parts: readonly Gram[], m: number): number[] {
  const a = Array.from({ length: m }, () => new Float64Array(m + 1));
  for (const g of parts) for (let i = 0; i < m; i++) { a[i][m] += g.xy[i]; for (let j = 0; j < m; j++) a[i][j] += g.xx[i * m + j]; }
  for (let i = 0; i < m; i++) a[i][i] += 1e-3;
  for (let c = 0; c < m; c++) {
    let p = c; for (let r = c + 1; r < m; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = c + 1; r < m; r++) { const f = a[r][c] / a[c][c]; for (let k = c; k <= m; k++) a[r][k] -= f * a[c][k]; }
  }
  const w = new Array<number>(m).fill(0);
  for (let r = m - 1; r >= 0; r--) { let s = a[r][m]; for (let k = r + 1; k < m; k++) s -= a[r][k] * w[k]; w[r] = s / a[r][r]; }
  return w;
}
export const fit = (rows: readonly { user: number; x: readonly number[]; y: number }[], m: number) => solve(grams(rows, m), m);
const predict = (w: readonly number[], x: readonly number[]) => w.reduce((s, v, i) => s + v * x[i], 0);
const quantile = (sorted: readonly number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];
const REPEATS = 1000;
const draw = <T>(items: readonly T[], rng: () => number) => items.map(() => items[Math.floor(rng() * items.length)]);
const interval = (values: number[]): [number, number] => { values.sort((a, b) => a - b); return [quantile(values, 0.025), quantile(values, 0.975)]; };

/** Drop in mean squared error from `worse` to `better`, with a 95% interval from resampling users. */
export function improvement(rows: readonly Row[], worse: (r: Row) => number, better: (r: Row) => number, seed = 11) {
  const by = new Map<number, [number, number]>();
  for (const r of rows) { const u = by.get(r.user) ?? [0, 0]; u[0] += (worse(r) - r.y) ** 2 - (better(r) - r.y) ** 2; u[1]++; by.set(r.user, u); }
  const users = [...by.values()], rng = random(seed), ratio = (set: readonly [number, number][]) => set.reduce((s, u) => s + u[0], 0) / set.reduce((s, u) => s + u[1], 0);
  return { drop: ratio(users), interval: interval(Array.from({ length: REPEATS }, () => ratio(draw(users, rng)))) };
}

/** Part 3: change in rating that goes with moving a habit from its 25th to its 75th percentile, across users and within each user. */
export function habitEffects(rows: readonly Row[], seed = 12) {
  const m = MODELS.C, all = grams(rows, m);
  const count = new Map<number, number>(); for (const r of rows) count.set(r.user, (count.get(r.user) ?? 0) + 1);
  // Within-user: subtract each user's own mean, so only their change over time counts. Calendar time is added as a column.
  const repeat = rows.filter(r => count.get(r.user)! > 1), k = m + 1, sums = new Map<number, number[]>();
  const wide = (r: Row) => [...r.x, (r.at - STUDY.from) / (365 * DAY), r.y];
  for (const r of repeat) { const v = wide(r), s = sums.get(r.user); if (s) v.forEach((z, i) => { s[i] += z; }); else sums.set(r.user, v); }
  const own = grams(repeat.map(r => { const s = sums.get(r.user)!, n = count.get(r.user)!, v = wide(r).map((z, i) => z - s[i] / n); return { user: r.user, x: v.slice(0, k), y: v[k] }; }), k);
  const rng = random(seed), a = solve(all, m), b = solve(own, k);
  const as = Array.from({ length: REPEATS }, () => solve(draw(all, rng), m)), bs = Array.from({ length: REPEATS }, () => solve(draw(own, rng), k));
  const single = HABITS.map((habit, i) => {
    const used = rows.filter(r => !habit.needsPractice || r.habits.rated > 0);
    const values = used.map(r => habit.of(r.habits)).sort((p, q) => p - q), raw = used.map(r => r.habits[habit.name]).sort((p, q) => p - q);
    return { name: habit.name as string, from: quantile(raw, 0.25), to: quantile(raw, 0.75), moves: [[START + i, quantile(values, 0.75) - quantile(values, 0.25)]] };
  });
  // Problems and active days rise together, so each alone can hide the other: also move both at once.
  const both = { name: "problems and activeDays together", from: single[0].from, to: single[0].to, moves: [...single[0].moves, ...single[1].moves] };
  return { rows: rows.length, users: count.size, repeatUsers: sums.size, habits: [both, ...single].map(({ name, from, to, moves }) => {
    const effect = (w: readonly number[]) => moves.reduce((s, [at, step]) => s + w[at] * step, 0);
    const across = effect(a), within = effect(b), acrossInterval = interval(as.map(effect)), withinInterval = interval(bs.map(effect));
    return { name, from, to, across, acrossInterval, within, withinInterval,
      pass: Math.abs(across) >= 10 && Math.sign(across) === Math.sign(within) && (withinInterval[0] > 0 || withinInterval[1] < 0) };
  }) };
}

export function evaluate(rows: readonly Row[], seen: readonly Seen[], cutoff: number) {
  const span = (STUDY.exposureDays + STUDY.outcomeDays) * DAY;
  const train = rows.filter(r => !r.holdout && r.at + span <= cutoff), w = { A: fit(train, MODELS.A), B: fit(train, MODELS.B), C: fit(train, MODELS.C) };
  const mean = train.reduce((s, r) => s + r.y, 0) / train.length;
  const guess = { none: () => 0, average: () => mean, trend: (r: Row) => r.trend, A: (r: Row) => predict(w.A, r.x), B: (r: Row) => predict(w.B, r.x), C: (r: Row) => predict(w.C, r.x) };
  const score = (set: readonly Row[]) => {
    const rmse = Object.fromEntries(Object.entries(guess).map(([k, f]) => [k, Math.sqrt(set.reduce((s, r) => s + (f(r) - r.y) ** 2, 0) / set.length)]));
    const amount = improvement(set, guess.A, guess.B), mix = improvement(set, guess.B, guess.C);
    return { n: set.length, users: new Set(set.map(r => r.user)).size, rmse, amount, mix,
      part1: amount.interval[0] > 0 && mix.interval[0] > 0, part2: rmse.C < Math.min(rmse.none, rmse.average, rmse.trend) };
  };
  const late = rows.filter(r => r.at >= cutoff);
  // Who keeps competing, by how much they practised; weighted back to all eligible users.
  const levels: [string, number, number][] = [["0", 0, 0], ["1-9", 1, 9], ["10-29", 10, 29], ["30-99", 30, 99], ["100+", 100, Infinity]];
  const staying = levels.map(([label, lo, hi]) => {
    const set = seen.filter(s => s.habits.problems >= lo && s.habits.problems <= hi), total = set.reduce((s, r) => s + r.weight, 0);
    return { problems: label, n: set.length, stayed: set.reduce((s, r) => s + (r.stayed ? r.weight : 0), 0) / total };
  });
  return { train: train.length, tests: { unseen: score(late.filter(r => r.holdout)), later: score(late.filter(r => !r.holdout)) }, effects: habitEffects(rows), staying };
}
