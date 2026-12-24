import type { QueryClient } from "@tanstack/react-query";
import type { SheetRowInput } from "@shared/sheets";
import { csvToRows, workbookToRows } from "@shared/sheet-parse";

/** Only clubs the viewer is in; empty on your own sheet means it is private. */
export type SheetClub = { id: number; name: string };
export type SheetSummary = { id: number; title: string; color: string; wallpaper: string; sticker: string; sourceName: string; clubs: SheetClub[]; mine: boolean; ownerName: string; createdAt: string; total: number; done: number };
export type SheetItem = { id: number; position: number; url: string; title: string; note: string | null; codeforces: boolean; rating: number | null;
  problemName: string | null; tags: string[]; checked: boolean; done: boolean };
export type SheetDetail = { id: number; title: string; sourceName: string; color?: string; wallpaper?: string; sticker?: string; clubs: SheetClub[]; ownerName: string; mine: boolean; items: SheetItem[] };
export type ClubSheet = { id: number; title: string; ownerName: string; total: number; done: number };
export type SheetProgress = { sheet: { id: number; title: string }; students: Array<{ userId: number; username: string; name: string; total: number; done: number }> };
export type Consistency = { timeZone: string; timeZoneFromGoal: boolean; today: string; lastSyncedAt: string | null; streak: number; practiceDays: number;
  weeks: Array<{ start: string; end: string; solved: number; ticks: number }>; heatmap: Array<{ day: string; count: number }> };
export type UploadResult = { id: number; added: number; skipped: Array<{ row: number; reason: string }> };

/** Every sheet view reads a key under "/api/sheets" or a club's sheets, so one call refreshes them. */
export function refreshSheets(client: QueryClient) {
  return client.invalidateQueries({ predicate: q => typeof q.queryKey[0] === "string" && (q.queryKey[0].startsWith("/api/sheets") || /\/api\/clubs\/\d+\/sheets/.test(q.queryKey[0])) });
}

/** Read an uploaded file in the browser (D37). SheetJS is fetched only when a workbook is chosen (OV12). */
export async function readSheetFile(file: File): Promise<SheetRowInput[]> {
  if (file.size > 5 * 1024 * 1024) throw new Error("That file is over 5 MB. Keep only the problem list and try again.");
  if (/\.csv$/i.test(file.name) || file.type === "text/csv") return csvToRows(await file.text());
  if (!/\.(xlsx|xls|ods)$/i.test(file.name)) throw new Error("Choose an .xlsx, .xls, .ods or .csv file.");
  const xlsx = await import("xlsx");
  return workbookToRows(xlsx, await file.arrayBuffer());
}

export function sheetTitleFromFile(name: string) { return name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 120) || "Problem sheet"; }
export type SheetTemplateSummary = { id: string; title: string; by: string; sourceUrl: string; description: string; color: string; wallpaper: string; sticker: string; count: number };
