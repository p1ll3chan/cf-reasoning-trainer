// C9 club calendar: reading the four contest sites, who may edit, and the Google Calendar link.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { parseAtcoder, parseCodechef, parseLeetcode } from "../server/clubs/contest-feed";
import { googleCalendarUrl, type CalendarItem } from "../shared/calendar";
import { dayKey, itemDays, monthGrid } from "../client/src/lib/calendar";
import type { CodeforcesClient } from "../server/codeforces/client";

const at = (hours: number) => new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000 + hours * 3_600_000);
const jst = (d: Date) => `${new Date(d.getTime() + 9 * 3_600_000).toISOString().slice(0, 19).replace("T", " ")}+0900`;
// Row markup as AtCoder served it on 2026-12-24.
const atcoder = (rows: Array<[string, string, string, string]>) => `<div id="contest-table-upcoming"><h3>Upcoming Contests</h3><table><thead><tr><th>Start Time</th></tr></thead><tbody>${rows.map(([time, id, title, length]) => `
  <tr>
    <td class="text-center"><a href='http://www.timeanddate.com/worldclock/fixedtime.html?iso=20261226T2100&p1=248' target='blank'><time class='fixtime fixtime-full'>${time}</time></a></td>
    <td ><span aria-hidden='true' title="Algorithm">Ⓐ</span><span class="user-blue">◉</span> <a href="/contests/${id}">${title}</a></td>
    <td class="text-center">${length}</td><td class="text-center"> - 1999</td></tr>`).join("")}</tbody></table></div><div id="contest-table-recent"><table><tr><td>old</td></tr></table></div>`;

test("contest lists: times, names and links from each site; changed pages are errors, not empty lists", () => {
  const [abc] = parseAtcoder(atcoder([["2026-12-26 21:00:00+0900", "abc490", "Goods &amp; Co&#39;s Contest", "01:40"]]));
  assert.deepEqual(abc, { id: "abc490", name: "Goods & Co's Contest", url: "https://atcoder.jp/contests/abc490", startsAt: new Date("2026-12-26T12:00:00Z"), endsAt: new Date("2026-12-26T13:40:00Z") });
  assert.throws(() => parseAtcoder("<html>Just a moment</html>"), /table is missing/);
  assert.throws(() => parseAtcoder(atcoder([["soon", "abc490", "X", "01:40"]])), /rows have changed/);
  const row = { contest_code: "START271", contest_name: "Starters 271", contest_start_date_iso: "2026-12-30T20:00:00+05:30", contest_end_date_iso: "2026-12-30T22:00:00+05:30" };
  assert.deepEqual(parseCodechef({ status: "success", present_contests: [], future_contests: [row] }), [{ id: "START271", name: "Starters 271", url: "https://www.codechef.com/START271",
    startsAt: new Date("2026-12-30T14:30:00Z"), endsAt: new Date("2026-12-30T16:30:00Z") }]);
  assert.throws(() => parseCodechef({ status: "success", present_contests: [], future_contests: [{ ...row, contest_code: "../evil" }] }));
  assert.throws(() => parseCodechef({ status: "error" }));
  const lc = { title: "Weekly Contest 534", titleSlug: "weekly-contest-534", startTime: 1798338600, duration: 5400 };
  assert.equal(parseLeetcode({ data: { upcomingContests: [lc] } })[0].endsAt.toISOString(), new Date((1798338600 + 5400) * 1000).toISOString());
  assert.throws(() => parseLeetcode({ errors: [{}] }));
});

test("month view: Monday-first weeks cover the month; an event ending at midnight stays on its day", () => {
  for (const month of [new Date(2026, 11, 24), new Date(2027, 1, 1), new Date(2026, 2, 15), new Date(2026, 7, 31)]) {
    const days = monthGrid(month), keys = days.map(dayKey);
    assert.equal(days[0].getDay(), 1); assert.equal(new Set(keys).size, 42);
    assert.ok(keys.includes(dayKey(new Date(month.getFullYear(), month.getMonth(), 1))) && keys.includes(dayKey(new Date(month.getFullYear(), month.getMonth() + 1, 0))));
  }
  const local = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
  assert.deepEqual(itemDays({ startsAt: local(26, 22), endsAt: local(27, 0) }), ["2026-12-26"]);
  assert.deepEqual(itemDays({ startsAt: local(30, 22), endsAt: new Date(2027, 0, 1, 1).toISOString() }), ["2026-12-30", "2026-12-31", "2027-01-01"]);
});

test("Google Calendar link carries the title, UTC times, place, details and link", () => {
  const url = new URL(googleCalendarUrl({ title: "DP & graphs", startsAt: "2026-12-26T18:00:00+05:30", endsAt: "2026-12-26T19:30:00+05:30", url: "https://meet.example.com/a?b=1&c=2", location: "Lab 3", details: "Bring a laptop" }));
  assert.equal(url.origin + url.pathname, "https://calendar.google.com/calendar/render");
  assert.deepEqual(Object.fromEntries(url.searchParams), { action: "TEMPLATE", text: "DP & graphs", dates: "20261226T123000Z/20261226T140000Z", details: "Bring a laptop\n\nhttps://meet.example.com/a?b=1&c=2", location: "Lab 3" });
});

test("club calendar: contests load once and survive a failing site; only mentors, owners and club leads edit", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database;
  let calls: string[] = [], broken = false, upcoming: Array<[string, string, string, string]> = [[jst(at(24)), "abc490", "ABC 490", "01:40"], [jst(at(48)), "agc081", "AGC 081", "03:00"]];
  const contestFetch = (async (input: string | URL | Request) => {
    const url = String(input); calls.push(new URL(url).hostname);
    if (url.includes("atcoder")) return new Response(broken ? "<html>changed</html>" : atcoder(upcoming));
    if (url.includes("codechef")) return Response.json({ status: "success", present_contests: [], future_contests: [{ contest_code: "START271", contest_name: "Starters 271", contest_start_date_iso: at(30).toISOString(), contest_end_date_iso: at(32).toISOString() }] });
    return new Response("nope", { status: 503 });
  }) as typeof fetch;
  const cf = { contests: async () => { calls.push("codeforces"); return [{ id: 2300, name: "Codeforces Round 1144 (Div. 2)", type: "CF", phase: "BEFORE", durationSeconds: 7200, startTimeSeconds: at(26).getTime() / 1000 },
    { id: 1, name: "Old round", type: "CF", phase: "FINISHED", durationSeconds: 7200, startTimeSeconds: at(-26).getTime() / 1000 }]; } } as unknown as CodeforcesClient;
  const api = await testApi(db.config, db.database, cf, undefined, undefined, contestFetch);
  const person = async (type: "student" | "faculty" = "student") => { const b = new Browser(api.base, db.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number }; };
  try {
    const owner = await person("faculty"), mentor = await person("faculty"), lead = await person(), student = await person(), outsider = await person("faculty");
    const club = (await owner.b.request("POST", "/api/clubs", { name: "Calendar Club" })).data;
    for (const [p, role] of [[mentor, "mentor"], [lead, "student"], [student, "student"]] as const) {
      const invite = (await owner.b.request("POST", `/api/clubs/${club.id}/invites`, { role })).data;
      assert.equal((await p.b.request("POST", "/api/clubs/join", { code: invite.code })).status, 200);
    }
    assert.equal((await owner.b.request("PUT", `/api/clubs/${club.id}/members/${lead.id}/lead`, { lead: true })).status, 200);
    const base = `/api/clubs/${club.id}/calendar`, range = (from = at(-1), to = at(24 * 30)) => `${base}?from=${from.toISOString()}&to=${to.toISOString()}`;
    const read = async (p = student) => (await p.b.request("GET", range())).data;
    const due = () => pool.query("update contest_sources set attempted_at=now()-interval '7 hours'");
    const meeting = { kind: "meeting", title: "Weekly meetup", startsAt: at(20).toISOString(), endsAt: at(21).toISOString(), location: "Lab 3", link: "https://meet.example.com/x", details: "Bring a laptop" };

    await t.test("contests from every working site, in order, loaded once", async () => {
      const first = await read();
      assert.deepEqual(first.items.map((i: CalendarItem) => i.id), ["atcoder:abc490", "codeforces:2300", "codechef:START271", "atcoder:agc081"]);
      assert.equal(first.items[1].url, "https://codeforces.com/contests/2300");
      assert.deepEqual(first.sources.map((s: { source: string; failing: boolean }) => [s.source, s.failing]), [["atcoder", false], ["codechef", false], ["codeforces", false], ["leetcode", true]]);
      assert.deepEqual([...calls].sort(), ["atcoder.jp", "codeforces", "leetcode.com", "www.codechef.com"]);
      calls = []; await read(); assert.deepEqual(calls, [], "a second visit asks no site again");
    });

    await t.test("a changed page keeps the saved contests; a cancelled contest goes", async () => {
      const settled = async (check: (c: Awaited<ReturnType<typeof read>>) => boolean) => { for (let i = 0; i < 100; i++) { if (check(await read())) return; await new Promise(r => setTimeout(r, 30)); } assert.fail("the refresh did not finish"); };
      const failing = (c: { sources: Array<{ source: string; failing: boolean }> }) => c.sources.find(s => s.source === "atcoder")!.failing;
      const has = (c: { items: CalendarItem[] }, id: string) => c.items.some(i => i.id === id);
      broken = true; await due(); await settled(failing);
      assert.ok(has(await read(), "atcoder:agc081"));
      broken = false; upcoming = upcoming.slice(0, 1); await due(); await settled(c => !failing(c) && !has(c, "atcoder:agc081"));
      assert.ok(has(await read(), "atcoder:abc490"));
    });

    let eventId = 0;
    await t.test("owners, mentors and club leads add, edit and delete; students and outsiders can't", async () => {
      for (const p of [owner, mentor, lead]) {
        assert.equal((await read(p)).canEdit, true);
        const made = await p.b.request("POST", base, meeting); assert.equal(made.status, 201); eventId = made.data.id;
        assert.equal((await p.b.request("PUT", `${base}/${eventId}`, { ...meeting, title: "Moved" })).status, 200);
        if (p !== lead) assert.equal((await p.b.request("DELETE", `${base}/${eventId}`)).status, 200);
      }
      const seen = await read(student); assert.equal(seen.canEdit, false);
      const { id: _id, ...shown } = seen.items.find((i: CalendarItem) => i.eventId === eventId);
      assert.deepEqual(shown, { kind: "meeting", eventId, title: "Moved", startsAt: meeting.startsAt, endsAt: meeting.endsAt, url: meeting.link, location: "Lab 3", details: "Bring a laptop" });
      assert.equal(seen.items.length, 4);
      assert.equal((await student.b.request("POST", base, meeting)).status, 403);
      assert.equal((await student.b.request("PUT", `${base}/${eventId}`, meeting)).status, 403);
      assert.equal((await student.b.request("DELETE", `${base}/${eventId}`)).status, 403);
      assert.equal((await outsider.b.request("GET", range())).status, 404);
      assert.equal((await outsider.b.request("POST", base, meeting)).status, 404);
    });

    await t.test("another club can't see or change this club's events", async () => {
      const other = (await outsider.b.request("POST", "/api/clubs", { name: "Other" })).data, theirs = `/api/clubs/${other.id}/calendar`;
      assert.equal((await outsider.b.request("PUT", `${theirs}/${eventId}`, meeting)).status, 404);
      assert.equal((await outsider.b.request("DELETE", `${theirs}/${eventId}`)).status, 404);
      const items = (await outsider.b.request("GET", range().replace(base, theirs))).data.items as CalendarItem[];
      assert.ok(items.length && items.every(i => i.eventId === null));
    });

    await t.test("the club's own contests are shown, and bad input is refused", async () => {
      await pool.query("insert into club_contests(club_id,created_by,title,starts_at,duration_minutes,problem_keys) values($1,$2,'Friday round',$3,90,'[]')", [club.id, owner.id, at(5)]);
      const round = (await read()).items[0]; assert.equal(round.kind, "club-contest"); assert.equal(round.endsAt, at(6.5).toISOString());
      for (const [bad, message] of [[{ endsAt: meeting.startsAt }, /after the start/], [{ link: "javascript:alert(1)" }, /https/], [{ title: " " }, /title/], [{ endsAt: at(24 * 40).toISOString() }, /14 days/], [{ startsAt: "" }, /starts/], [{ kind: "codeforces" }, /./]] as const) {
        const r = await owner.b.request("POST", base, { ...meeting, ...bad }); assert.equal(r.status, 400, JSON.stringify(bad)); assert.match(r.data.message, message);
      }
      assert.equal((await student.b.request("GET", range(at(0), at(24 * 90)))).status, 400);
      assert.equal((await student.b.request("GET", base)).status, 400);
    });

    await t.test("a lead who loses the flag can't edit any more", async () => {
      await owner.b.request("PUT", `/api/clubs/${club.id}/members/${lead.id}/lead`, { lead: false });
      assert.equal((await lead.b.request("DELETE", `${base}/${eventId}`)).status, 403);
    });
  } finally { await api.close(); await db.close(); }
});
