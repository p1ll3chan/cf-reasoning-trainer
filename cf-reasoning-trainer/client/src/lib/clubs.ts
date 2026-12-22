import type { QueryClient } from "@tanstack/react-query";
import { apiRequest } from "./queryClient";
import type { ClubRole } from "@shared/clubs";

export type MyClub = { id: number; name: string; role: ClubRole; lead: boolean; memberCount: number };
export type ClubDetail = { id: number; name: string; role: ClubRole; lead: boolean; memberCount: number; studentCount: number; ownerCount: number;
  limits: { ownedClubs: number; members: number; activeCodes: number } };
export type Member = { userId: number; username: string; name: string; role: ClubRole; lead: boolean; joinedAt: string; rating: number | null };
export type StudentRow = { userId: number; username: string; name: string; lead: boolean; rating: number | null; hasHandle: boolean; open: number; overdue: number };
export type Summary = { student: { userId: number; username: string; name: string; handle: string | null; rating: number | null; maxRating: number | null; lastSyncedAt: string | null;
    lead: boolean; joinedAt: string };
  ratingHistory: Array<{ contestName: string; rating: number; at: string }>;
  recentSubmissions: Array<{ problemKey: string | null; problemName: string; problemRating: number | null; verdict: string | null; at: string }>;
  topics: Array<{ tag: string; tried: number; solved: number }>; solved180: number;
  assignments: { total: number; done: number; overdue: number };
  sheets: Array<{ id: number; title: string; total: number; done: number }> };
/** C7 D62: the club lead view. Activity only: no rating, handle or submissions. */
export type Activity = { timeZone: string; totals: { students: number; activeThisWeek: number; solved7: number };
  students: Array<{ userId: number; name: string; username: string; lead: boolean; activeDays7: number; solved7: number; sheetTicks7: number; assignmentsTotal: number; assignmentsDone: number }> };
export type Assignment = { id: number; problemKey: string; problemName: string; problemRating: number | null; url: string | null; note: string | null;
  dueOn: string | null; createdAt: string; done: boolean; autoDone: boolean; studentId: number; studentUsername: string; studentName: string;
  mentorName: string | null; hasNew: boolean };
export type Comment = { id: number; body: string; createdAt: string; authorId: number; authorUsername: string; authorName: string };
export type Invite = { id: number; role: "student" | "mentor"; createdAt: string; expiresAt: string | null; revokedAt: string | null; createdByName: string | null; active: boolean };
export type Sharing = { sharedWithMentors: number; sharesData: boolean;
  clubs: Array<{ id: number; name: string; role: ClubRole; staff: Array<{ username: string; name: string; role: ClubRole }> }> };

export async function getJson<T>(url: string, signal?: AbortSignal) { return (await apiRequest("GET", url, undefined, signal)).json() as Promise<T>; }
export async function send<T>(method: string, url: string, body?: unknown) { return (await apiRequest(method, url, body)).json() as Promise<T>; }

/** Every club view reads a key under "/api/clubs", so one call refreshes them after a change. */
export function refreshClubs(client: QueryClient) {
  return client.invalidateQueries({ predicate: query => typeof query.queryKey[0] === "string" && query.queryKey[0].startsWith("/api/clubs") });
}

export const roleLabel: Record<ClubRole, string> = { owner: "Owner", mentor: "Mentor", student: "Student" };
export function shortDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";
}
export function minutesAgo(value: string | null) {
  if (!value) return null;
  const minutes = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 60000));
  return minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min ago` : minutes < 1440 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`;
}
