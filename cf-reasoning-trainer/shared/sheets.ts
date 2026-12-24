// C3 problem sheets: the row contract both the browser parser and the server use (D38, OV2).
import { z } from "zod";

export const SHEET_LIMITS = { rows: 500, sheetsPerAccount: 50, url: 500, title: 200, note: 500, sheetTitle: 120, sourceName: 200 } as const;
/** Request body cap for the create route; the global /api parser stays at 16 KB (OV1). */
export const SHEET_BODY_LIMIT = "1mb";

const CODEFORCES_HOSTS = new Set(["codeforces.com", "www.codeforces.com", "m1.codeforces.com", "m2.codeforces.com", "m3.codeforces.com"]);
const INDEX = /^[A-Z][0-9]?$/;

/**
 * A Codeforces problemset or contest problem from a link or a plain id ("1850C"), else null.
 * Host-checked and path-only, so gym links and look-alike URLs stay manual items (OV2).
 */
export function parseCodeforcesProblem(raw: string): { contestId: number; index: string } | null {
  const text = raw.trim();
  const plain = /^(\d{1,6})\s*([A-Za-z][0-9]?)$/.exec(text);
  if (plain) return { contestId: Number(plain[1]), index: plain[2].toUpperCase() };
  let url: URL;
  try { url = new URL(text); } catch { return null; }
  if (!["http:", "https:"].includes(url.protocol) || !CODEFORCES_HOSTS.has(url.hostname.toLowerCase())) return null;
  const parts = url.pathname.split("/").filter(Boolean);
  let contest: string | undefined, index: string | undefined;
  if (parts.length === 4 && parts[0] === "problemset" && parts[1] === "problem") [contest, index] = [parts[2], parts[3]];
  else if (parts.length === 4 && parts[0] === "contest" && parts[2] === "problem") [contest, index] = [parts[1], parts[3]];
  if (!contest || !index || !/^\d{1,6}$/.test(contest) || !INDEX.test(index.toUpperCase())) return null;
  return { contestId: Number(contest), index: index.toUpperCase() };
}

export const problemsetUrl = (p: { contestId: number; index: string }) => `https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`;

/** One row as the browser parser sends it: its spreadsheet row number, the link and optional text (OV11). */
export const sheetRowInput = z.object({
  row: z.number().int().min(1).max(1_048_576),
  link: z.string().max(2000),
  title: z.string().max(2000).optional(),
  note: z.string().max(2000).optional(),
}).strict();
export type SheetRowInput = z.infer<typeof sheetRowInput>;

/** The clubs a sheet is tagged with; members of each see it. Empty means private. */
const clubIds = z.array(z.number().int().positive()).max(50, "Choose at most 50 clubs").transform(ids => [...new Set(ids)]);
export const createSheetInput = z.object({
  title: z.string().trim().min(1, "Give the sheet a name").max(SHEET_LIMITS.sheetTitle),
  sourceName: z.string().trim().max(SHEET_LIMITS.sourceName).default(""),
  rows: z.array(sheetRowInput).min(1, "The file has no rows").max(SHEET_LIMITS.rows, `A sheet can have at most ${SHEET_LIMITS.rows} rows`),
  clubIds: clubIds.default([]),
}).strict();
export const renameSheetInput = z.object({ title: z.string().trim().min(1, "Give the sheet a name").max(SHEET_LIMITS.sheetTitle) }).strict();
export const shareSheetInput = z.object({ clubIds }).strict();

export type SheetItemDraft = { position: number; url: string; title: string; note: string | null; contestId: number | null; index: string | null };
export type RowProblem = { row: number; reason: string };

/** Apply the row contract: keep valid rows in order, report the rest by spreadsheet row number (D38). */
export function normalizeRows(rows: SheetRowInput[]): { items: SheetItemDraft[]; skipped: RowProblem[] } {
  const items: SheetItemDraft[] = [], skipped: RowProblem[] = [], seen = new Set<string>();
  for (const input of rows) {
    const link = input.link.trim();
    if (!link) { skipped.push({ row: input.row, reason: "no link" }); continue; }
    const cf = parseCodeforcesProblem(link);
    let url: string;
    if (cf) url = problemsetUrl(cf);
    else {
      let parsed: URL;
      try { parsed = new URL(link); } catch { skipped.push({ row: input.row, reason: "not a link" }); continue; }
      if (!["http:", "https:"].includes(parsed.protocol)) { skipped.push({ row: input.row, reason: "only http and https links are allowed" }); continue; }
      url = parsed.toString();
    }
    if (url.length > SHEET_LIMITS.url) { skipped.push({ row: input.row, reason: `link longer than ${SHEET_LIMITS.url} characters` }); continue; }
    if (seen.has(url)) { skipped.push({ row: input.row, reason: "duplicate of an earlier row" }); continue; }
    const title = (input.title ?? "").trim();
    const note = (input.note ?? "").trim();
    if (title.length > SHEET_LIMITS.title) { skipped.push({ row: input.row, reason: `title longer than ${SHEET_LIMITS.title} characters` }); continue; }
    if (note.length > SHEET_LIMITS.note) { skipped.push({ row: input.row, reason: `note longer than ${SHEET_LIMITS.note} characters` }); continue; }
    seen.add(url);
    items.push({ position: items.length + 1, url, title: title || (cf ? `${cf.contestId}${cf.index}` : new URL(url).hostname), note: note || null,
      contestId: cf?.contestId ?? null, index: cf?.index ?? null });
  }
  return { items, skipped };
}

// ---- Consistency (D40, D41) ----
export const CONSISTENCY_WINDOW = { weeks: 12, heatmapDays: 182 } as const;
export type PracticeDay = { day: string; solved: number; ticks: number };

export function addDays(day: string, offset: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Streak, weekly counts and heatmap from practice days (each day already in the student's time zone).
 * A practice day has at least one first-accepted problem or tick-off. The streak counts consecutive
 * practice days ending today, or yesterday when today has none yet.
 */
export function consistencyStats(days: PracticeDay[], today: string) {
  const byDay = new Map(days.filter(d => d.solved + d.ticks > 0).map(d => [d.day, d]));
  let cursor = byDay.has(today) ? today : addDays(today, -1), streak = 0;
  while (byDay.has(cursor)) { streak++; cursor = addDays(cursor, -1); }
  // Weeks are rolling 7-day windows ending today, oldest first.
  const weeks = Array.from({ length: CONSISTENCY_WINDOW.weeks }, (_, i) => {
    const end = addDays(today, -7 * (CONSISTENCY_WINDOW.weeks - 1 - i)), start = addDays(end, -6);
    let solved = 0, ticks = 0;
    for (let d = start; d <= end; d = addDays(d, 1)) { const e = byDay.get(d); if (e) { solved += e.solved; ticks += e.ticks; } }
    return { start, end, solved, ticks };
  });
  const heatmap = Array.from({ length: CONSISTENCY_WINDOW.heatmapDays }, (_, i) => {
    const day = addDays(today, i - CONSISTENCY_WINDOW.heatmapDays + 1), e = byDay.get(day);
    return { day, count: e ? e.solved + e.ticks : 0 };
  });
  return { streak, practiceDays: heatmap.filter(h => h.count > 0).length, weeks, heatmap };
}
