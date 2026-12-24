// Pure rules behind U2-U7: contest standings, the notes Markdown renderer, default sheet data,
// the straight-line rating trend used as a baseline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { appearanceInput, consistencyScore, contestInput, standings } from "../shared/practice";
import { renderMarkdown } from "../client/src/lib/markdown";
import { SHEET_TEMPLATES } from "../shared/sheet-templates";
import { ratingTrend } from "../script/target-fit";
import { createSheetInput, normalizeRows } from "../shared/sheets";

const t0 = new Date("2026-12-20T10:00:00Z");
const at = (min: number) => new Date(t0.getTime() + min * 60_000);

test("standings: ICPC order, 20-minute penalty per wrong try, compile errors and out-of-window submissions ignored", () => {
  const members = [{ userId: 1, name: "Asha", handle: "a" }, { userId: 2, name: "Ben", handle: "b" }, { userId: 3, name: "Chen", handle: null }];
  const rows = standings(members, ["c:1:A", "c:1:B"], t0, 120, [
    { userId: 1, problemKey: "c:1:A", verdict: "WRONG_ANSWER", createdAt: at(5) },
    { userId: 1, problemKey: "c:1:A", verdict: "COMPILATION_ERROR", createdAt: at(6) },
    { userId: 1, problemKey: "c:1:A", verdict: "OK", createdAt: at(10) },
    { userId: 1, problemKey: "c:1:B", verdict: "OK", createdAt: at(130) }, // after the end
    { userId: 2, problemKey: "c:1:A", verdict: "OK", createdAt: at(40) },
    { userId: 2, problemKey: "c:1:B", verdict: "OK", createdAt: at(50) },
    { userId: 3, problemKey: "c:1:A", verdict: "OK", createdAt: at(-5) }, // before the start
  ]);
  assert.deepEqual(rows.map(r => [r.name, r.solved, r.penalty]), [["Ben", 2, 90], ["Asha", 1, 30], ["Chen", 0, 0]]);
  assert.deepEqual(rows[1].cells[0], { problemKey: "c:1:A", solvedAtMinute: 10, wrongBefore: 1 });
});

test("leaderboard score rewards consistency, not rating", () => {
  assert.ok(consistencyScore(20, 5, 6) > consistencyScore(5, 1, 2));
  assert.equal(consistencyScore(0, 0, 0), 0);
});

test("notes Markdown escapes HTML and only links http(s)", () => {
  const html = renderMarkdown("# Idea\n**dp** on `a[i]` <script>alert(1)</script>\n- one\n- two\n[x](javascript:alert(1)) [cf](https://codeforces.com)\n```\nint main(){<b>}\n```\n$O(n)$");
  assert.doesNotMatch(html, /<script|<b>|href="javascript/);
  assert.match(html, /<h3>Idea<\/h3>/);
  assert.match(html, /<strong>dp<\/strong>/);
  assert.match(html, /<code>a\[i\]<\/code>/);
  assert.match(html, /<ul>\n<li>one<\/li>\n<li>two<\/li>\n<\/ul>/);
  assert.match(html, /<a href="https:\/\/codeforces.com" target="_blank" rel="noopener noreferrer">cf<\/a>/);
  assert.match(html, /<pre><code>int main\(\)\{&lt;b&gt;\}<\/code><\/pre>/);
  assert.match(html, /<code class="math">O\(n\)<\/code>/);
  assert.doesNotMatch(renderMarkdown(`[a](https://x.test/" onmouseover="alert(1))`), /" onmouseover/, "quotes can't break out of the link");
});

test("default sheets match their published sizes and pass the sheet upload contract", () => {
  const sizes = Object.fromEntries(SHEET_TEMPLATES.map(t => [t.id, t.rows.length]));
  assert.deepEqual(sizes, { "blind-75": 75, "neetcode-150": 150, "atcoder-bootcamp": 300, "striver-a2z": 414, "striver-sde": 117, "atcoder-typical90": 90, "pck-prelims": 252, "pck-finals": 314 });
  for (const t of SHEET_TEMPLATES) {
    const input = createSheetInput.parse({ title: t.title, sourceName: t.by, rows: t.rows.map((r, i) => ({ row: i + 1, link: r.link, title: r.title, note: r.note })) });
    const { items, skipped } = normalizeRows(input.rows);
    assert.equal(skipped.length, 0, `${t.id} has no rejected rows`);
    assert.equal(new Set(items.map(i => i.url)).size, t.rows.length, `${t.id} links are unique`);
  }
  const bootcamp = SHEET_TEMPLATES.find(t => t.id === "atcoder-bootcamp")!;
  assert.equal(bootcamp.rows[0].link, "https://atcoder.jp/contests/abc139/tasks/abc139_b");
  assert.equal(bootcamp.rows.find(r => r.title === "codefestival_2016_qualB_b")!.link, "https://atcoder.jp/contests/codefestival_2016_qualB/tasks/codefestival_2016_qualB_b");
});

test("rating trend: least-squares slope per day with a residual spread", () => {
  const day = 86_400_000;
  const trend = ratingTrend([0, 10, 20, 30].map((d, i) => ({ at: new Date(t0.getTime() + d * day), rating: 1000 + i * 50 })))!;
  assert.ok(Math.abs(trend.slope - 5) < 1e-9, "50 points every 10 days is 5 a day");
  assert.ok(trend.residual < 1e-6);
  assert.equal(ratingTrend([{ at: t0, rating: 1200 }]), null, "one contest is not a trend");
});

test("inputs: appearance names and contest problem limits are closed lists", () => {
  assert.equal(appearanceInput.safeParse({ accent: "pink", wallpaper: "dots" }).success, true);
  assert.equal(appearanceInput.safeParse({ accent: "url(evil)", wallpaper: "dots" }).success, false);
  assert.equal(contestInput.safeParse({ title: "R", startsAt: t0.toISOString(), durationMinutes: 120, problems: Array(27).fill("1A") }).success, false);
});
