import type { ContestSource } from "./calendar";
import type { PracticeStats } from "./leagues";

// The student Home page: what to do next, what's coming up and what went well. All of it is the caller's own or their clubs'.
export const HOME_LIMITS = { contests: 3, unfinished: 3, news: 5, newsDays: 14, winDays: 30, unfinishedDays: 180, reach: 400 } as const;

/** `club` is set for a club's own contest, which opens in the club instead of on a contest site. */
export type HomeContest = { id: string; kind: ContestSource | "club-contest"; title: string; startsAt: string; endsAt: string; url: string | null; clubId: number | null; clubName: string | null };
export type UnfinishedProblem = { problemKey: string; name: string; rating: number | null; contest: string | null; triedAt: string; tries: number };
export type HomeWeek = { solved: number; days: number; minutes: number };
export type NewsKind = "assignment" | "contest" | "event" | "link";
export type ClubNews = { id: string; kind: NewsKind; clubId: number; clubName: string; title: string; at: string };
export type HomeWin = { kind: "hardest"; name: string; problemKey: string; rating: number; at: string } | { kind: "rating"; rating: number; contest: string; at: string }
  | { kind: "sheet"; sheetId: number; title: string; at: string };
export type HomeFeed = { contests: HomeContest[]; /** some contest sites have not been read yet */ contestsLoading: boolean;
  /** the caller's own league numbers, the same as on the club board */ practice: PracticeStats;
  unfinished: UnfinishedProblem[]; week: HomeWeek; previousWeek: HomeWeek; news: ClubNews[]; wins: HomeWin[] };

/** The next few contests by start time. A Codeforces round is always included when one is listed, because the training plan is built on them. */
export function pickContests<T extends Pick<HomeContest, "kind">>(contests: T[]): T[] {
  const next = contests.slice(0, HOME_LIMITS.contests);
  const round = next.some(c => c.kind === "codeforces") ? undefined : contests.find(c => c.kind === "codeforces");
  return round ? [...next, round] : next;
}

/** "in 2 d 4 h", "in 35 min", or "live now" once it has started. */
export function countdown(startsAt: string, now: number) {
  const minutes = Math.ceil((Date.parse(startsAt) - now) / 60_000);
  if (minutes <= 0) return "live now";
  const days = Math.floor(minutes / 1440), hours = Math.floor((minutes % 1440) / 60);
  return `in ${days ? `${days} d${hours ? ` ${hours} h` : ""}` : hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ""}` : `${minutes} min`}`;
}
