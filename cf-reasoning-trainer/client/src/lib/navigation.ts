import type { ClubRole } from "@shared/clubs";

export const navigation = [
  { href: "/dashboard", label: "Home", icon: "dashboard" },
  { href: "/today", label: "Today", icon: "today" },
  { href: "/reasoning", label: "Profile", icon: "reasoning" },
  { href: "/clubs", label: "Clubs", icon: "clubs" },
  { href: "/sheets", label: "Sheets", icon: "sheets" },
  { href: "/blogs", label: "Blogs", icon: "blogs" },
  { href: "/progress", label: "Progress", icon: "progress" },
  { href: "/settings", label: "Settings", icon: "settings" },
] as const;

export type TrainingRoute = (typeof navigation)[number]["href"];

// C7 D64: the faculty workspace. Faculty run clubs; the practice pages stay in the student workspace.
export const facultyNavigation = navigation.filter(item => (["/dashboard", "/clubs", "/sheets", "/blogs", "/settings"] as string[]).includes(item.href))
  .map(item => item.href === "/dashboard" ? { ...item, label: "Clubs today" } : item.href === "/clubs" ? { ...item, label: "Manage clubs" } : item);

// Inside a club the sidebar lists that club's sections instead of the general pages.
const sections = [
  { id: "home", label: "Club home" },
  { id: "calendar", label: "Calendar" },
  { id: "blitz", label: "Blitz", show: "player" },
  { id: "contests", label: "Contests" },
  { id: "mine", label: "My assignments", show: "student" },
  { id: "students", label: "Students", show: "staff" },
  { id: "assignments", label: "Assignments", show: "staff" },
  { id: "requests", label: "Requests", show: "staff" },
  { id: "ask", label: "Ask coach", show: "student" },
  { id: "sheets", label: "Sheets" },
  { id: "library", label: "Library" },
  { id: "members", label: "Members", show: "owner" },
  { id: "invites", label: "Invite codes", show: "owner" },
] as const;
export type ClubSectionId = (typeof sections)[number]["id"];
export type ClubSection = { id: ClubSectionId; label: string };

/** The sections this member can open. Faculty accounts don't race in Blitz (C7 D64). */
export function clubSections(role: ClubRole, faculty: boolean): ClubSection[] {
  const allowed = { player: !faculty, student: role === "student", staff: role !== "student", owner: role === "owner" };
  return sections.filter(s => !("show" in s) || allowed[s.show]).map(({ id, label }) => ({ id, label }));
}
/** The section named by ?tab=, or the club home when it is missing, unknown or not for this member. */
export const currentSection = (search: string, list: ClubSection[]) => list.find(s => s.id === new URLSearchParams(search).get("tab")) ?? list[0];
export const clubPath = (clubId: number, section: ClubSectionId = "home") => `/clubs/${clubId}${section === "home" ? "" : `?tab=${section}`}`;
/** The club a page belongs to: the club itself or one of its student profiles. */
export function clubOf(location: string) {
  const match = /^\/clubs\/([1-9]\d*)(\/students\/[^/]+)?\/?$/.exec(location);
  return match ? { id: Number(match[1]), student: !!match[2] } : null;
}

/** Pages with the problem and editor side by side use the whole window; reading pages keep a comfortable line length. */
export const isWidePage = (location: string) => location === "/today" || location.startsWith("/practice/");
