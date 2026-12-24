import { consistencyScore } from "./practice";

// Leagues and badges for the club leaderboard. Both are worked out from the same three numbers the board shows
// (active days, streak and topics over the last 30 days), so they move with practice and never use the Codeforces rating.
export type PracticeStats = { activeDays30: number; streak: number; tags30: number };
export const POINTS = { day: consistencyScore(1, 0, 0), streakDay: consistencyScore(0, 1, 0), topic: consistencyScore(0, 0, 1) } as const;

/** `from` is the score a league starts at. Colours avoid the role colours (DESIGN.md) and all take ink text. */
export const LEAGUES = [
  { id: "bronze", name: "Bronze", from: 1, color: "#D99A6C" },
  { id: "silver", name: "Silver", from: 80, color: "#D4D4D8" },
  { id: "gold", name: "Gold", from: 160, color: "#FDE047" },
  { id: "platinum", name: "Platinum", from: 250, color: "#5EEAD4" },
  { id: "diamond", name: "Diamond", from: 350, color: "#7DD3FC" },
  { id: "crown", name: "Crown", from: 450, color: "#C4B5FD" },
  { id: "champion", name: "Champion", from: 550, color: "#FB923C" },
] as const;
export type League = (typeof LEAGUES)[number];
export type LeagueId = League["id"];
const DIVISIONS = ["III", "II", "I"] as const;
export type Rank = { league: League; /** null in Champion, which has no divisions */ division: (typeof DIVISIONS)[number] | null; label: string; score: number;
  /** the next step up, or null at the top */ next: { label: string; at: number } | null; /** 0 to 1 through the current step */ progress: number };

// Every step from Bronze III to Champion, lowest first.
const STEPS = LEAGUES.flatMap((league, i): Array<Pick<Rank, "league" | "division" | "label"> & { at: number }> => { const above = LEAGUES[i + 1];
  if (!above) return [{ league, division: null, label: league.name, at: league.from }];
  return DIVISIONS.map((division, d) => ({ league, division, label: `${league.name} ${division}`, at: Math.round(league.from + d * (above.from - league.from) / DIVISIONS.length) })); });

/** The league for a score, or null before any practice in the last 30 days. */
export function rankFor(score: number): Rank | null {
  const i = STEPS.filter(s => score >= s.at).length - 1;
  if (i < 0) return null;
  const { at, ...step } = STEPS[i], next = STEPS[i + 1];
  return { ...step, score, next: next ? { label: next.label, at: next.at } : null, progress: next ? (score - at) / (next.at - at) : 1 };
}

export const BADGES = [
  { id: "streak-7", name: "Week streak", how: "Practise 7 days in a row", value: s => s.streak, goal: 7 },
  { id: "streak-30", name: "Month streak", how: "Practise 30 days in a row", value: s => s.streak, goal: 30 },
  { id: "streak-100", name: "Hundred streak", how: "Practise 100 days in a row", value: s => s.streak, goal: 100 },
  { id: "regular", name: "Regular", how: "Practise on 15 of the last 30 days", value: s => s.activeDays30, goal: 15 },
  { id: "always", name: "Always on", how: "Practise on 25 of the last 30 days", value: s => s.activeDays30, goal: 25 },
  { id: "explorer", name: "Explorer", how: "Solve problems on 10 topics in 30 days", value: s => s.tags30, goal: 10 },
  { id: "all-rounder", name: "All-rounder", how: "Solve problems on 20 topics in 30 days", value: s => s.tags30, goal: 20 },
] as const satisfies ReadonlyArray<{ id: string; name: string; how: string; goal: number; value: (s: PracticeStats) => number }>;
export type Badge = (typeof BADGES)[number];
export type BadgeId = Badge["id"];
export const earnedBadges = (stats: PracticeStats): Badge[] => BADGES.filter(b => b.value(stats) >= b.goal);
/** For a crowded row: only the best badge of each kind (streak, days, topics). */
export function topBadges(stats: PracticeStats): Badge[] {
  const earned = earnedBadges(stats);
  return earned.filter((b, i) => !earned.slice(i + 1).some(later => kind(later) === kind(b)));
}
const kind = (b: Badge) => b.id.startsWith("streak") ? "streak" : b.id === "regular" || b.id === "always" ? "days" : "topics";
/** The unearned badge closest to being earned. */
export function nextBadge(stats: PracticeStats): (Badge & { have: number }) | null {
  const open = BADGES.filter(b => b.value(stats) < b.goal).map(b => ({ ...b, have: b.value(stats) }));
  return open.sort((a, b) => b.have / b.goal - a.have / a.goal || a.goal - b.goal)[0] ?? null;
}
export const statsScore = (s: PracticeStats) => consistencyScore(s.activeDays30, s.streak, s.tags30);
