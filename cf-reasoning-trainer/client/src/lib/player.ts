// Dashboard logic as pure functions (U1 D48, D51, D56), so the rules are testable without a browser.
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "./queryClient";
import type { CfProfile } from "./codeforces";
import type { TrainingOverview } from "./training";

/** Codeforces rank names and colours by rating (Codeforces' published thresholds). The colours are in index.css, lighter in dark mode. */
const RANKS = [
  { min: 3000, name: "Legendary Grandmaster", color: "var(--rank-red)" }, { min: 2600, name: "International Grandmaster", color: "var(--rank-red)" },
  { min: 2400, name: "Grandmaster", color: "var(--rank-red)" }, { min: 2300, name: "International Master", color: "var(--rank-orange)" },
  { min: 2100, name: "Master", color: "var(--rank-orange)" }, { min: 1900, name: "Candidate Master", color: "var(--rank-violet)" },
  { min: 1600, name: "Expert", color: "var(--rank-blue)" }, { min: 1400, name: "Specialist", color: "var(--rank-cyan)" },
  { min: 1200, name: "Pupil", color: "var(--rank-green)" }, { min: -Infinity, name: "Newbie", color: "var(--rank-gray)" },
] as const;
export function rankOf(rating: number | null | undefined) {
  if (rating === null || rating === undefined) return { name: "Unrated", color: "hsl(var(--foreground))" };
  const rank = RANKS.find(r => rating >= r.min)!;
  return { name: rank.name, color: rank.color };
}

export type NextAction =
  | { kind: "connect" | "retry-sync" | "set-goal" | "plan" | "empty"; label: string; detail: string }
  | { kind: "resume" | "start"; label: string; detail: string; assignmentId: number }
  | { kind: "done"; label: string; detail: string; extraTag: string | null }
  | { kind: "rest"; label: string; detail: string };

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const IN_PROGRESS = new Set(["thinking", "implementing", "paused_thinking", "paused_implementing"]);

/** The one "Do this next" action: first matching rule wins (D51). */
export function nextAction(profile: CfProfile | null | undefined, overview: TrainingOverview | undefined, weakestTag: string | null): NextAction {
  if (profile === null) return { kind: "connect", label: "Connect your Codeforces handle", detail: "Your rating and solves appear here in a minute." };
  if (profile?.lastError) return { kind: "retry-sync", label: "Retry sync", detail: "The last Codeforces sync didn't finish. Your numbers may be out of date." };
  if (!overview?.goal) return { kind: "set-goal", label: "Set your target", detail: "Pick a rating and a deadline to get a daily plan." };
  const today = overview.today;
  if (today && today.capacityMinutes < 15) {
    const days = overview.goal.trainingDays;
    const dow = new Date(`${today.day}T00:00:00Z`).getUTCDay();
    const next = [1, 2, 3, 4, 5, 6, 7].map(n => (dow + n) % 7).find(d => days.includes(d));
    return { kind: "rest", label: "Rest day", detail: next === undefined ? "No training days set." : `Back ${WEEKDAYS[next]}.` };
  }
  if (!today?.generated) return { kind: "plan", label: "Build today's plan", detail: "Three problems sized to your time and level." };
  // A plan with nothing in it is not a finished day: say so instead of claiming the streak is safe.
  if (!today.assignments.length) return { kind: "empty", label: "Open today's plan", detail: "No problems fit today's plan yet. You can adjust it there." };
  const active = today.assignments.filter(a => !["postponed", "rescheduled"].includes(a.status));
  const running = active.find(a => IN_PROGRESS.has(a.status));
  if (running) return { kind: "resume", label: `Resume ${running.name}`, detail: `${running.rating} · ${running.plannedMinutes} min planned`, assignmentId: running.id };
  const pending = active.find(a => a.status === "pending");
  if (pending) return { kind: "start", label: `Start ${pending.name}`, detail: `${pending.rating} · ${pending.plannedMinutes} min`, assignmentId: pending.id };
  return { kind: "done", label: "Done for today. Streak is safe.", detail: weakestTag ? `Extra: a ${weakestTag} problem` : "Come back tomorrow for a new plan.", extraTag: weakestTag };
}

export type SkillProfile = { rating: number; rated: boolean; attempts: number;
  /** Weakest first. `skill` is the rating with a small topic adjustment, so topics sit close together. */
  weakest: TopicSkill[]; tags: TopicSkill[] } | null;
export type TopicSkill = { tag: string; skill: number; attempts: number; evidence: "own" | "estimated" };
export const topicNote = (t: TopicSkill) => `about ${t.skill} · ${t.evidence === "own" ? `${t.attempts} tries` : "estimated"}`;
export function useSkillProfile(userId: number) {
  return useQuery({ queryKey: ["/api/training/skill", userId], queryFn: async ({ signal }) =>
    await (await apiRequest("GET", "/api/training/skill", undefined, signal)).json() as SkillProfile });
}
export function browserTimeZone() { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"; } catch { return "UTC"; } }

/** A short text alternative for the rating sparkline (D58). */
export function ratingSummary(history: Array<{ newRating: number }>) {
  if (!history.length) return "No rated contests yet";
  const last = history.slice(-6);
  const change = last[last.length - 1].newRating - (last.length > 1 ? last[0].newRating : last[0].newRating);
  return `Rating ${last[last.length - 1].newRating}, ${change >= 0 ? "up" : "down"} ${Math.abs(change)} over ${last.length} contests`;
}
