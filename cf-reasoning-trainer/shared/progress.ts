// The Progress page's "am I on track?" answer: the T1 estimate (docs/TARGET_MODEL_EVAL.md) put into three plain groups.
// It describes what similar Codeforces users did. It is not a promise, and practice is not an input.
import type { GoalOdds } from "./training";

/** The estimate is only as fine as tenths, so the groups use the same rounding as the words beside them. */
export const tenths = (chance: number) => Math.round(chance * 10);
export const TRACK_FROM = { onTrack: 5, stretch: 2 } as const;
export type TrackStatus = "on_track" | "stretch" | "unlikely" | "reached" | "past" | "too_far" | "unknown";
export function trackStatus(odds: GoalOdds): TrackStatus {
  if (odds.status !== "ok") return odds.status === "unrated" || odds.status === "inactive" ? "unknown" : odds.status;
  const t = tenths(odds.chance);
  return t >= TRACK_FROM.onTrack ? "on_track" : t >= TRACK_FROM.stretch ? "stretch" : "unlikely";
}

export type GoalTrack = {
  target: number; deadline: string; odds: GoalOdds;
  /** the same estimate on the day this target was set; null in the first week or when there was none */
  start: { chance: number; rating: number; at: string } | null;
  /** planned practice days since the target was set, at most the last 30, and how many had practice */
  days: { planned: number; kept: number; extra: number; since: string };
  /** rated contests in the last 30 days */ contests30: number;
  /** only when the target is unlikely or too far: goals that at least half of similar users reached */
  closer: { target: number; chance: number } | null; later: { deadline: string; chance: number } | null;
};
