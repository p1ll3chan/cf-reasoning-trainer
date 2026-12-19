// C3 row contract, link matcher, spreadsheet parser and consistency math (D37, D38, D40, OV2, OV3, OV11).
import { test } from "node:test";
import assert from "node:assert/strict";
import * as XLSX from "xlsx";
import { consistencyStats, normalizeRows, parseCodeforcesProblem } from "../shared/sheets";
import { csvToRows, parseCsv, workbookToRows } from "../shared/sheet-parse";

test("parseCodeforcesProblem: problemset, contest, mirrors and plain ids match; gym and look-alikes don't (OV2)", () => {
  const ok = { contestId: 1850, index: "C" };
  for (const link of ["https://codeforces.com/problemset/problem/1850/C", "http://www.codeforces.com/contest/1850/problem/c",
    "https://m1.codeforces.com/contest/1850/problem/C", "https://m3.codeforces.com/problemset/problem/1850/C?locale=en", "1850C", "1850 c"])
    assert.deepEqual(parseCodeforcesProblem(link), ok, link);
  assert.deepEqual(parseCodeforcesProblem("https://codeforces.com/contest/2034/problem/G1"), { contestId: 2034, index: "G1" });
  for (const link of ["https://codeforces.com/gym/102001/problem/A", "https://evil.com/?x=codeforces.com/contest/1/problem/A",
    "https://codeforces.com.evil.com/contest/1/problem/A", "https://codeforces.com/contest/1850", "javascript:codeforces.com/contest/1/problem/A", "abc"])
    assert.equal(parseCodeforcesProblem(link), null, link);
});

test("normalizeRows: keeps order, canonicalises CF links, rejects unsafe or oversized rows by row number (D38)", () => {
  const { items, skipped } = normalizeRows([
    { row: 2, link: " https://m2.codeforces.com/contest/1850/problem/c ", title: " Word " },
    { row: 3, link: "data:text/html,hi" },
    { row: 4, link: "https://example.com/" + "a".repeat(600) },
    { row: 5, link: "https://example.com/p", title: "t".repeat(201) },
    { row: 6, link: "https://example.com/p", note: "fine" },
    { row: 7, link: "1850C" },
  ]);
  assert.deepEqual(items, [
    { position: 1, url: "https://codeforces.com/problemset/problem/1850/C", title: "Word", note: null, contestId: 1850, index: "C" },
    { position: 2, url: "https://example.com/p", title: "example.com", note: "fine", contestId: null, index: null },
  ]);
  assert.deepEqual(skipped.map(s => s.row), [3, 4, 5, 7]);
});

test("CSV: quoted fields, header detection and the first-column fallback", () => {
  assert.deepEqual(parseCsv('a,"b, ""c""",d\r\n1,2,3\n'), [["a", 'b, "c"', "d"], ["1", "2", "3"]]);
  assert.deepEqual(csvToRows("﻿Title,Problem Link,Notes\nWord,https://codeforces.com/contest/1850/problem/C,easy\n,,\nTwo Sum,https://leetcode.com/problems/two-sum/,\n"), [
    { row: 2, link: "https://codeforces.com/contest/1850/problem/C", title: "Word", note: "easy" },
    { row: 4, link: "https://leetcode.com/problems/two-sum/", title: "Two Sum" },
  ]);
  assert.deepEqual(csvToRows("1850C\nhttps://codeforces.com/contest/1850/problem/D\n"), [{ row: 1, link: "1850C" }, { row: 2, link: "https://codeforces.com/contest/1850/problem/D" }]);
});

function workbook(rows: unknown[][], links: Record<string, string> = {}) {
  const sheet = XLSX.utils.aoa_to_sheet(rows);
  for (const [ref, target] of Object.entries(links)) sheet[ref].l = { Target: target };
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, sheet, "Problems");
  return XLSX.write(book, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
}

test("xlsx: reads link columns, hyperlinked titles and malformed rows from a real workbook (OV3)", () => {
  const data = workbook([
    ["Problem Name", "Topic", "Notes"],
    ["Word on the Paper", "strings", "start here"],
    ["Balanced Round", "sorting", ""],
    [],
    ["Not a link at all", "", "no hyperlink"],
    [42, "number", ""],
  ], { A2: "https://codeforces.com/contest/1850/problem/C", A3: "https://codeforces.com/problemset/problem/1850/D" });
  const rows = workbookToRows(XLSX, data);
  assert.deepEqual(rows, [
    { row: 2, link: "https://codeforces.com/contest/1850/problem/C", title: "Word on the Paper", note: "start here" },
    { row: 3, link: "https://codeforces.com/problemset/problem/1850/D", title: "Balanced Round" },
    { row: 5, link: "Not a link at all", note: "no hyperlink" },
    { row: 6, link: "42" },
  ]);
  const { items, skipped } = normalizeRows(rows);
  assert.equal(items.length, 2);
  assert.deepEqual(skipped, [{ row: 5, reason: "not a link" }, { row: 6, reason: "not a link" }]);
  assert.deepEqual(workbookToRows(XLSX, workbook([["Link"], ["https://codeforces.com/contest/2034/problem/G1"]])), [{ row: 2, link: "https://codeforces.com/contest/2034/problem/G1" }]);
  assert.deepEqual(workbookToRows(XLSX, workbook([[]])), []);
});

test("consistencyStats: streak ends today or yesterday, rolling weeks, 182-day heatmap (D40)", () => {
  const day = (d: string, solved = 1, ticks = 0) => ({ day: d, solved, ticks });
  const yesterdayRun = consistencyStats([day("2026-12-09"), day("2026-12-10"), day("2026-12-11")], "2026-12-12");
  assert.equal(yesterdayRun.streak, 3);
  assert.equal(consistencyStats([day("2026-12-12", 0, 1), day("2026-12-11")], "2026-12-12").streak, 2);
  assert.equal(consistencyStats([day("2026-12-10")], "2026-12-12").streak, 0);
  assert.equal(consistencyStats([day("2026-12-12", 0, 0)], "2026-12-12").streak, 0, "an empty day isn't practice");
  const stats = consistencyStats([day("2026-12-12", 2, 1), day("2026-12-06", 1), day("2026-12-05", 4)], "2026-12-12");
  assert.equal(stats.weeks.length, 12);
  assert.deepEqual(stats.weeks.at(-1), { start: "2026-12-06", end: "2026-12-12", solved: 3, ticks: 1 });
  assert.deepEqual(stats.weeks.at(-2), { start: "2026-11-29", end: "2026-12-05", solved: 4, ticks: 0 });
  assert.equal(stats.heatmap.length, 182);
  assert.deepEqual([stats.heatmap[0].day, stats.heatmap.at(-1)], ["2026-06-14", { day: "2026-12-12", count: 3 }]);
  assert.equal(stats.practiceDays, 3);
});
