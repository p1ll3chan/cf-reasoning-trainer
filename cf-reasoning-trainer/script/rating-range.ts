// Fit and test the likely 90-day rating range (docs/RATING_RANGE_EVAL.md) on the contest lists from rating-history.ts.
import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { groupOf, RANGE_DAYS, RANGE_GROUPS, rangeKeys, ratingRange, type RangeGroup, type RangeTable } from "../server/training/rating-range";
import { targetState, type TargetState } from "../server/training/target-model";
import { loadHistories, random, type History } from "./target-fit";

const DAY = 86_400, TAIL = 0.1, MIN_CELL = 400;
export const RANGE_GATE = { overall: 0.02, group: 0.05, minGroup: 500 };
export type Row = { user: number; state: TargetState; /** rating points gained by the end */ change: number };

/** Quarterly snapshots of recently active people who entered a contest in the following 90 days. */
export function rangeRows(users: readonly History[], holdout: boolean, from: number, to: number): Row[] {
  const out: Row[] = [];
  users.forEach((h, user) => {
    if (h.holdout !== holdout) return;
    for (let at = from; at + RANGE_DAYS * DAY <= to; at += 91 * DAY) {
      const state = targetState(h.points, at, h.contestsBefore); if (!state) continue;
      const later = h.points.filter(p => p.at > at && p.at <= at + RANGE_DAYS * DAY).at(-1);
      if (later) out.push({ user, state, change: later.rating - state.rating });
    }
  });
  return out;
}
const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
export function fitRange(rows: readonly Row[], minCell = MIN_CELL): RangeTable {
  const cells = new Map<string, number[]>();
  for (const r of rows) for (const k of rangeKeys(r.state)) { const c = cells.get(k); if (c) c.push(r.change); else cells.set(k, [r.change]); }
  const table: RangeTable = {};
  for (const [k, v] of cells) if (v.length >= minCell || k === "") { v.sort((a, b) => a - b); table[k] = [quantile(v, TAIL), quantile(v, 1 - TAIL)]; }
  return table;
}
/** Interval score: the width, plus a penalty for each point outside it. Lower is better. */
const score = (low: number, high: number, y: number) => high - low + (2 / (2 * TAIL)) * Math.max(0, low - y, y - high);

export function evaluateRange(table: RangeTable, rows: readonly Row[]) {
  const all = table[""], per = rows.map(r => { const g = ratingRange(table, r.state), y = r.state.rating + r.change;
    return { r, below: y < g.low, above: y > g.high, width: g.high - g.low, gain: score(all[0], all[1], r.change) - score(g.low, g.high, y) }; });
  const rate = (set: typeof per) => ({ n: set.length, below: set.filter(x => x.below).length / set.length, above: set.filter(x => x.above).length / set.length, inside: set.filter(x => !x.below && !x.above).length / set.length, width: set.reduce((s, x) => s + x.width, 0) / set.length });
  const overall = rate(per), groups = (Object.keys(RANGE_GROUPS) as RangeGroup[]).flatMap(name =>
    Array.from({ length: RANGE_GROUPS[name].edges.length + 1 }, (_, g) => ({ group: `${name} ${g}`, set: per.filter(x => groupOf(name, x.r.state) === g) })).filter(x => x.set.length >= RANGE_GATE.minGroup).map(x => ({ group: x.group, ...rate(x.set) })));
  // Improvement over one range for everyone, resampling whole people.
  const people = new Map<number, [number, number]>(); for (const x of per) { const p = people.get(x.r.user) ?? [0, 0]; p[0] += x.gain; p[1]++; people.set(x.r.user, p); }
  const list = [...people.values()], rng = random(7), means = Array.from({ length: 200 }, () => { let s = 0, n = 0; for (let i = 0; i < list.length; i++) { const p = list[Math.floor(rng() * list.length)]; s += p[0]; n += p[1]; } return s / n; }).sort((a, b) => a - b);
  const worst = Math.max(...groups.map(g => Math.abs(g.inside - 0.8)));
  return { overall, groups, worst, gain: { mean: per.reduce((s, x) => s + x.gain, 0) / per.length, low: means[5], high: means[194] },
    pass: { overall: Math.abs(overall.inside - 0.8) <= RANGE_GATE.overall && Math.abs(overall.below - TAIL) <= RANGE_GATE.overall && Math.abs(overall.above - TAIL) <= RANGE_GATE.overall, groups: worst <= RANGE_GATE.group, better: means[5] > 0 } };
}

async function main() {
  const mode = process.argv[2]; if (mode !== "tune" && mode !== "fit") { console.error("rating-range: npm run rating-range -- tune | fit\ntune  only data before the cutoff\nfit   fits, writes the table and runs the gate once\nSpends money: no."); process.exit(1); }
  const s = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000, { users } = await loadHistories("data/ratings");
  const cutoff = s(mode === "tune" ? "2024-07-01" : "2025-07-01"), end = mode === "tune" ? s("2025-07-01") : users.reduce((m, h) => Math.max(m, h.points.at(-1)!.at), 0);
  const train = rangeRows(users, false, s("2022-01-01"), cutoff), table = fitRange(train);
  if (mode === "fit") await writeFile("server/training/rating-range.json", JSON.stringify(table) + "\n");
  const later = evaluateRange(table, rangeRows(users, false, cutoff, end));
  console.log(JSON.stringify({ mode, train: train.length, cells: Object.keys(table).length, ...(mode === "fit" ? { unseen: evaluateRange(table, rangeRows(users, true, cutoff, end)) } : {}), later }, null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
