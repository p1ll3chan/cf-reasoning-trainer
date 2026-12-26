import { z } from "zod";
import { webLink } from "./library";

// C13 club announcements: staff and leads post them, they stay at the top of the club page, and every member is told in the app.
export const ANNOUNCEMENT_LIMITS = { perClub: 100, title: 120, body: 2000, top: 3, unread: 20 } as const;
const L = ANNOUNCEMENT_LIMITS;

export const announcementInput = z.object({
  title: z.string().trim().min(1, "Enter a title").max(L.title, `Keep the title under ${L.title} characters`),
  body: z.string().trim().max(L.body, `Keep the details under ${L.body} characters`).nullish().transform(v => v || null),
  /** When it leaves the top of the club page; null keeps it there. */
  topUntil: z.string().datetime({ offset: true, message: "Choose a valid date" }).nullish().transform(v => v ?? null),
}).strict();
export type AnnouncementInput = z.output<typeof announcementInput>;
export const announcementSeenInput = z.object({ id: z.number().int().positive().max(2147483647) }).strict();

/** `postedBy` is null once that person has left the club. */
export type Announcement = { id: number; title: string; body: string | null; topUntil: string | null; postedBy: string | null; createdAt: string; edited: boolean; isNew: boolean };
export type ClubAnnouncements = { canEdit: boolean; items: Announcement[] };
export type UnreadAnnouncement = { id: number; clubId: number; clubName: string; title: string };

/** The newest few that haven't run out stay on top. New ones always do, so nothing is marked as read while hidden. */
export function splitAnnouncements(items: Announcement[], now: number) {
  const current = items.filter(a => !a.topUntil || Date.parse(a.topUntil) > now);
  const top = current.filter((a, i) => i < L.top || a.isNew);
  return { top, earlier: items.filter(a => !top.includes(a)) };
}

/** Text cut into plain parts and web links, so an address in an announcement can be opened. */
export function linkParts(text: string): Array<{ text: string; url: string | null }> {
  return text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]'])/g).filter(Boolean).map(part => ({ text: part, url: /^https?:\/\//.test(part) ? webLink(part) : null }));
}
