// The likely rating range (docs/RATING_RANGE_EVAL.md): where similar Codeforces users ended up 90 days later,
// among those who entered at least one rated contest in that time. A table of past outcomes, not a promise.
import type { TargetState } from "./target-model";

export const RANGE_DAYS = 90;
export const RANGE_GROUPS = {
  rating: { edges: [1000, 1200, 1400, 1600, 1900, 2400], of: (s: TargetState) => s.rating },
  contests: { edges: [3, 6, 15], of: (s: TargetState) => s.contests },
  recent: { edges: [1, 4], of: (s: TargetState) => s.recent90 },
  trend: { edges: [-50, 51], of: (s: TargetState) => s.change90 },
} as const;
export type RangeGroup = keyof typeof RANGE_GROUPS;
const ORDER = ["rating", "contests", "recent", "trend"] as const;
export const groupOf = (name: RangeGroup, s: TargetState) => RANGE_GROUPS[name].edges.filter(e => RANGE_GROUPS[name].of(s) >= e).length;

/** Most detailed group first; a thin one falls back to the wider group after it. */
export function rangeKeys(s: TargetState): string[] {
  const parts = ORDER.map(name => groupOf(name, s));
  return ORDER.map((_, i) => parts.slice(0, ORDER.length - i).join(".")).concat("");
}
/** Change in rating points that 1 in 10 fell below and 1 in 10 rose above. */
export type RangeTable = Record<string, [low: number, high: number]>;
export function ratingRange(table: RangeTable, s: TargetState): { low: number; high: number } {
  const [low, high] = table[rangeKeys(s).find(k => k in table)!];
  return { low: s.rating + low, high: s.rating + high };
}

/** Ratings below this see the band; 0 turns it off. It failed its test for 1900-2399; the user chose to show it below that (2026-12-26). */
export const RANGE_SHOWN_BELOW: number = 1900;
