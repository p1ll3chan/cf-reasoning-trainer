// Client types and hooks for U2 (workspace), U4 (analytics), U7 (appearance, focus).
import { useQuery } from "@tanstack/react-query";
import { getJson } from "./clubs";
import type { Appearance } from "@shared/practice";

export type Analytics = {
  handle: string; rating: number | null; target: number | null; deadline: string | null; solvedTotal: number;
  history: Array<{ at: string; rating: number; contest: string }>;
  verdicts: Array<{ verdict: string; n: number }>;
  daily: Array<{ day: string; solved: number; tried: number }>;
  bands: Array<{ band: number; solved: number }>;
  tags: Array<{ tag: string; solved: number; tried: number }>;
  projection: { days: number; expected: number; low: number; high: number; reachDays: number | null; basis: string } | null;
  last30: { solved: number; activeDays: number };
} | null;
export type Workspace = {
  problem: { key: string; name: string; rating: number | null; url: string | null; tags: string[]; contestId: number; index: string };
  source: string; notes: string; samples: Array<{ input: string; output: string }>; updatedAt: string | null; solved: boolean;
  coach: { runner: boolean };
};
export type RunResult =
  | { status: "unavailable"; reason: string }
  | { status: "judged"; verdict: string; passed: number; total: number; failedTest: number | null; diagnostics: string | null;
      tests: Array<{ index: number; verdict: string; wallMs: number }> };
export type Focus = { tags: string[]; available: Array<{ tag: string; n: number }> };

export function useAnalytics(userId: number) {
  return useQuery({ queryKey: ["/api/practice/analytics", userId], queryFn: ({ signal }) => getJson<Analytics>("/api/practice/analytics", signal) });
}
export function useWorkspace(problemKey: string | null) {
  return useQuery({ queryKey: ["/api/practice/problems", problemKey], enabled: !!problemKey,
    queryFn: ({ signal }) => getJson<Workspace>(`/api/practice/problems/${encodeURIComponent(problemKey!)}`, signal) });
}
export function useAppearance(enabled: boolean) {
  return useQuery({ queryKey: ["/api/practice/appearance"], enabled, staleTime: Infinity, queryFn: ({ signal }) => getJson<Appearance>("/api/practice/appearance", signal) });
}
export function useFocus() {
  return useQuery({ queryKey: ["/api/practice/focus"], queryFn: ({ signal }) => getJson<Focus>("/api/practice/focus", signal) });
}

export const VERDICT_LABEL: Record<string, string> = { OK: "Accepted", WRONG_ANSWER: "Wrong answer", TIME_LIMIT_EXCEEDED: "Time limit", RUNTIME_ERROR: "Runtime error",
  COMPILATION_ERROR: "Compile error", MEMORY_LIMIT_EXCEEDED: "Memory limit", accepted: "Accepted", wrong_answer: "Wrong answer", time_limit: "Time limit",
  memory_limit: "Memory limit", runtime_error: "Runtime error", output_limit: "Output limit", compile_error: "Compile error" };
