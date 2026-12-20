// Turns an uploaded .xlsx or .csv into sheet rows in the browser (C3 D37), so the server never parses a
// binary file. SheetJS is passed in: the page loads it with a dynamic import, tests import it directly (OV11, OV12).
import type * as XLSX from "xlsx";
import type { SheetRowInput } from "./sheets";

const LINK_HEADERS = ["problem link", "link", "url", "problem url", "problem", "links"];
const TITLE_HEADERS = ["title", "problem name", "name", "problem title"];
const NOTE_HEADERS = ["notes", "note", "comment", "comments", "remarks"];

/** RFC 4180-style CSV: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], field = "", quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === "") quoted = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && input[i + 1] === "\n") i++; row.push(field); rows.push(row); row = []; field = ""; }
    else field += ch;
  }
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

type Grid = Array<{ row: number; cells: Array<{ text: string; link?: string }> }>;

/** Find the header row and columns; without a recognised header the first column is the link (the demo's fallback). */
export function gridToRows(grid: Grid): SheetRowInput[] {
  const firstFilled = grid.find(r => r.cells.some(c => c.text.trim() || c.link));
  if (!firstFilled) return [];
  const names = firstFilled.cells.map(c => c.text.trim().toLowerCase());
  const pick = (options: string[]) => names.findIndex(n => options.includes(n));
  let linkCol = pick(LINK_HEADERS), titleCol = pick(TITLE_HEADERS); const noteCol = pick(NOTE_HEADERS);
  const hasHeader = linkCol >= 0 || titleCol >= 0;
  // A sheet whose only header is a title column usually keeps the link as that cell's hyperlink (OV3).
  if (hasHeader && linkCol < 0) linkCol = titleCol;
  if (!hasHeader) { linkCol = 0; titleCol = -1; }
  const out: SheetRowInput[] = [];
  for (const r of grid) {
    if (hasHeader && r === firstFilled) continue;
    if (!r.cells.some(c => c.text.trim() || c.link)) continue;
    const cell = r.cells[linkCol] ?? { text: "" };
    const text = cell.text.trim();
    const looksLikeLink = /^https?:\/\//i.test(text) || /^\d{1,6}\s*[A-Za-z][0-9]?$/.test(text);
    const link = looksLikeLink ? text : cell.link ?? text;
    const titleCell = titleCol >= 0 ? r.cells[titleCol] : undefined;
    const title = titleCell && titleCol !== linkCol ? titleCell.text : !looksLikeLink && cell.link ? text : undefined;
    const note = noteCol >= 0 ? r.cells[noteCol]?.text : undefined;
    out.push({ row: r.row, link: link.slice(0, 2000), ...(title ? { title: title.slice(0, 2000) } : {}), ...(note ? { note: note.slice(0, 2000) } : {}) });
  }
  return out;
}

export function csvToRows(text: string): SheetRowInput[] {
  return gridToRows(parseCsv(text).map((cells, i) => ({ row: i + 1, cells: cells.map(t => ({ text: t })) })));
}

/** First worksheet of an .xlsx/.xls workbook, reading cell hyperlinks as well as text (OV3). */
export function workbookToRows(xlsx: typeof XLSX, data: ArrayBuffer): SheetRowInput[] {
  const book = xlsx.read(data, { type: "array", cellHTML: false, cellFormula: false, sheetRows: 2002 });
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet || !sheet["!ref"]) return [];
  const range = xlsx.utils.decode_range(sheet["!ref"]);
  const grid: Grid = [];
  for (let r = range.s.r; r <= Math.min(range.e.r, range.s.r + 2000); r++) {
    const cells = [];
    for (let c = range.s.c; c <= Math.min(range.e.c, range.s.c + 20); c++) {
      const cell = sheet[xlsx.utils.encode_cell({ r, c })] as XLSX.CellObject | undefined;
      cells.push({ text: cell ? String(cell.w ?? cell.v ?? "") : "", ...(cell?.l?.Target ? { link: cell.l.Target } : {}) });
    }
    grid.push({ row: r + 1, cells });
  }
  return gridToRows(grid);
}
