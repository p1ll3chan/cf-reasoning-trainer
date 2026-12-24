import type { CalendarItem } from "@shared/calendar";

/** A local calendar day, as 2026-12-26. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** Six Monday-first weeks that contain the whole month. Built from day numbers, so clock changes don't shift a day. */
export function monthGrid(month: Date) {
  const lead = (new Date(month.getFullYear(), month.getMonth(), 1).getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, i) => new Date(month.getFullYear(), month.getMonth(), 1 - lead + i));
}
/** Every local day an item touches. One that ends exactly at midnight doesn't count for the next day. */
export function itemDays(item: Pick<CalendarItem, "startsAt" | "endsAt">) {
  const start = new Date(item.startsAt), last = dayKey(new Date(Date.parse(item.endsAt) - 1)), out: string[] = [];
  for (let i = 0; i < 40; i++) { const key = dayKey(new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)); out.push(key); if (key >= last) break; }
  return out;
}
