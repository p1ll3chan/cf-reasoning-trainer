import { z } from "zod";

// C9 club calendar: contests from four sites next to the club's own meetings and events.
export const CONTEST_SOURCES = ["codeforces", "atcoder", "codechef", "leetcode"] as const;
export type ContestSource = (typeof CONTEST_SOURCES)[number];
export const EVENT_KINDS = ["meeting", "event"] as const;
export type EventKind = (typeof EVENT_KINDS)[number];
export type CalendarKind = ContestSource | EventKind | "club-contest";
export const KIND_LABEL: Record<CalendarKind, string> = { codeforces: "Codeforces", atcoder: "AtCoder", codechef: "CodeChef", leetcode: "LeetCode",
  "club-contest": "Club contest", meeting: "Meeting", event: "Event" };

/** `eventId` is set only for the club's own meetings and events, the ones that can be edited. */
export type CalendarItem = { id: string; kind: CalendarKind; eventId: number | null; title: string; startsAt: string; endsAt: string; url: string | null; location: string | null; details: string | null };
export type ClubCalendar = { canEdit: boolean; items: CalendarItem[]; sources: Array<{ source: ContestSource; refreshedAt: string | null; failing: boolean }> };

const DAY = 86_400_000;
export const CALENDAR_LIMITS = { rangeDays: 62, eventDays: 14, clubEvents: 1000 } as const;
const when = (label: string) => z.string({ required_error: `Choose when it ${label}` }).datetime({ offset: true, message: `Choose when it ${label}` });
const optional = (max: number, message: string) => z.string().trim().max(max, message).nullish().transform(v => v || null);
export const clubEventInput = z.object({
  kind: z.enum(EVENT_KINDS), title: z.string().trim().min(1, "Enter a title").max(120, "Keep the title under 120 characters"),
  startsAt: when("starts"), endsAt: when("ends"),
  location: optional(200, "Keep the place under 200 characters"), details: optional(1000, "Keep the details under 1000 characters"),
  link: optional(500, "That link is too long").refine(v => v === null || (/^https:\/\//i.test(v) && URL.canParse(v)), "Links must start with https://"),
}).strict().superRefine((v, ctx) => {
  const length = Date.parse(v.endsAt) - Date.parse(v.startsAt), fail = (message: string) => ctx.addIssue({ code: "custom", message });
  if (length <= 0) fail("The end must be after the start");
  else if (length > CALENDAR_LIMITS.eventDays * DAY) fail(`An event can last ${CALENDAR_LIMITS.eventDays} days at most`);
  if (Math.abs(Date.parse(v.startsAt) - Date.now()) > 730 * DAY) fail("Choose a date within two years of today");
});
export type ClubEventInput = z.output<typeof clubEventInput>;
export const calendarRange = z.object({ from: z.string().datetime({ offset: true }), to: z.string().datetime({ offset: true }) }).refine(v => {
  const length = Date.parse(v.to) - Date.parse(v.from); return length > 0 && length <= CALENDAR_LIMITS.rangeDays * DAY; }, `Ask for ${CALENDAR_LIMITS.rangeDays} days at most`);

/** Google's own "new event" page, filled in. The person saves it to their calendar there, so we need no access to their account. */
export function googleCalendarUrl(item: Pick<CalendarItem, "title" | "startsAt" | "endsAt" | "url" | "location" | "details">) {
  const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:]|\.\d{3}/g, "");
  const params = new URLSearchParams({ action: "TEMPLATE", text: item.title, dates: `${stamp(item.startsAt)}/${stamp(item.endsAt)}` });
  const details = [item.details, item.url].filter(Boolean).join("\n\n");
  if (details) params.set("details", details);
  if (item.location) params.set("location", item.location);
  return `https://calendar.google.com/calendar/render?${params}`;
}
