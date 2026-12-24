// C3 problem sheets (docs/CLUB_PLATFORM_PLAN.md D36-D43): the row contract, privacy of personal
// and club sheets, progress from submissions and tick-offs, limits, and consistency in the student's time zone.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { createSheetService } from "../server/sheets/service";
import { SHEET_LIMITS } from "../shared/sheets";

type Account = { browser: Browser; id: number };
const rows = (links: string[]) => links.map((link, i) => ({ row: i + 2, link, title: `P${i + 1}` }));

test("C3 sheets: upload contract, privacy, sharing, progress and consistency", { timeout: 240_000 }, async t => {
  const fixture = await testDatabase(); const { pool } = fixture.database;
  const api = await testApi(fixture.config, fixture.database);
  const account = async (name: string, type: "student" | "faculty" = "student"): Promise<Account> => {
    const browser = new Browser(api.base, fixture.config.APP_ORIGIN);
    const { response } = await browser.register(type);
    await pool.query("update users set name=$1 where id=$2", [name, response.data.user.id]);
    return { browser, id: response.data.user.id };
  };
  try {
    await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags) values
      ('c:1850:C',1850,'C','Word on the Paper','PROGRAMMING',800,true,'https://codeforces.com/problemset/problem/1850/C','{strings}'),
      ('c:1850:D',1850,'D','Balanced Round','PROGRAMMING',900,true,'https://codeforces.com/problemset/problem/1850/D','{sortings}')`);
    const owner = await account("Olive Owner", "faculty"), mentor = await account("Milo Mentor", "faculty"), student = await account("Sam Student"), outsider = await account("Out Sider");
    const { data: club } = await owner.browser.request("POST", "/api/clubs", { name: "Greenwood High CP Club" });
    const { data: invite } = await owner.browser.request("POST", `/api/clubs/${club.id}/invites`, {});
    assert.equal((await student.browser.request("POST", "/api/clubs/join", { code: invite.code })).status, 200);
    const mentorCode = async () => (await owner.browser.request("POST", `/api/clubs/${club.id}/invites`, { role: "mentor" })).data.code as string;
    assert.equal((await mentor.browser.request("POST", "/api/clubs/join", { code: await mentorCode() })).status, 200);

    let sheetId = 0, cfItem = 0, manualItem = 0;
    await t.test("upload keeps valid rows, matches Codeforces links and reports bad rows by row number (D38)", async () => {
      const upload = await mentor.browser.request("POST", "/api/sheets", { title: "DP warm-up", sourceName: "dp.xlsx", rows: [
        { row: 2, link: "https://codeforces.com/contest/1850/problem/C", title: "Word on the Paper" },
        { row: 3, link: "1850D" },
        { row: 4, link: "https://leetcode.com/problems/two-sum/", title: "Two Sum", note: "warm-up" },
        { row: 5, link: "javascript:alert(1)" },
        { row: 6, link: "https://codeforces.com/gym/102001/problem/A" },
        { row: 7, link: "https://m2.codeforces.com/problemset/problem/1850/C" },
        { row: 8, link: "" },
      ] });
      assert.equal(upload.status, 201);
      sheetId = upload.data.id;
      assert.equal(upload.data.added, 4, "C, D, LeetCode and the gym link (kept as a manual item)");
      assert.deepEqual(upload.data.skipped, [{ row: 5, reason: "only http and https links are allowed" }, { row: 7, reason: "duplicate of an earlier row" }, { row: 8, reason: "no link" }]);
      const detail = await mentor.browser.request("GET", `/api/sheets/${sheetId}`);
      assert.deepEqual(detail.data.items.map((i: { codeforces: boolean; problemName: string | null }) => [i.codeforces, i.problemName]),
        [[true, "Word on the Paper"], [true, "Balanced Round"], [false, null], [false, null]]);
      cfItem = detail.data.items[0].id; manualItem = detail.data.items[2].id;
      const allBad = await mentor.browser.request("POST", "/api/sheets", { title: "Bad", rows: [{ row: 2, link: "not a link" }] });
      assert.equal(allBad.status, 400);
      assert.match(allBad.data.message, /row 2: not a link/);
      assert.equal((await mentor.browser.request("POST", "/api/sheets", { title: "Too big", rows: rows(Array.from({ length: 501 }, (_, i) => `https://example.com/${i}`)) })).status, 400);
    });

    await t.test("the upload route accepts a 500-row sheet over the 16 KB API limit, and other routes keep it (OV1)", async () => {
      const big = rows(Array.from({ length: SHEET_LIMITS.rows }, (_, i) => `https://example.com/problems/${"x".repeat(60)}/${i}`));
      const upload = await outsider.browser.request("POST", "/api/sheets", { title: "Big course", rows: big });
      assert.equal(upload.status, 201);
      assert.equal(upload.data.added, SHEET_LIMITS.rows);
      assert.equal((await outsider.browser.request("PATCH", `/api/sheets/${upload.data.id}`, { title: "x".repeat(20_000) })).status, 413);
      const huge = rows(Array.from({ length: 500 }, (_, i) => `https://example.com/${"y".repeat(2100)}${i}`));
      assert.equal((await outsider.browser.request("POST", "/api/sheets", { title: "Huge", rows: huge })).status, 413);
    });

    await t.test("personal sheets are private; club sheets are visible to members while the sharer is staff (D39, OV5)", async () => {
      assert.equal((await student.browser.request("GET", `/api/sheets/${sheetId}`)).status, 404);
      assert.equal((await student.browser.request("POST", `/api/sheets/${sheetId}/share`, { clubIds: [club.id] })).status, 404);
      assert.equal((await outsider.browser.request("POST", `/api/sheets/${sheetId}/share`, { clubIds: [club.id] })).status, 404);
      assert.equal((await mentor.browser.request("POST", `/api/sheets/${sheetId}/share`, { clubIds: [club.id] })).status, 200);
      assert.equal((await student.browser.request("GET", `/api/sheets/${sheetId}`)).status, 200);
      assert.equal((await student.browser.request("PATCH", `/api/sheets/${sheetId}`, { title: "Mine now" })).status, 403);
      assert.equal((await outsider.browser.request("GET", `/api/sheets/${sheetId}`)).status, 404);
      const studentSheet = await student.browser.request("POST", "/api/sheets", { title: "My own", rows: rows(["1850C"]) });
      assert.equal((await student.browser.request("POST", `/api/sheets/${studentSheet.data.id}/share`, { clubIds: [club.id] })).status, 403, "students can't share with a club");
      const listed = await student.browser.request("GET", `/api/clubs/${club.id}/sheets`);
      assert.deepEqual(listed.data.map((s: { id: number }) => s.id), [sheetId]);
      // When the sharer stops being staff here, the sheet is hidden from members with no cleanup write.
      assert.equal((await owner.browser.request("DELETE", `/api/clubs/${club.id}/members/${mentor.id}`)).status, 200);
      assert.equal((await student.browser.request("GET", `/api/sheets/${sheetId}`)).status, 404);
      assert.equal((await mentor.browser.request("POST", "/api/clubs/join", { code: await mentorCode() })).status, 200);
      assert.equal((await student.browser.request("GET", `/api/sheets/${sheetId}`)).status, 200);
    });

    await t.test("an upload can go straight to several clubs; each viewer sees only the names of clubs they are in (C11)", async () => {
      const second = (await owner.browser.request("POST", "/api/clubs", { name: "Second club" })).data;
      const upload = (clubIds: number[], from = owner) => from.browser.request("POST", "/api/sheets", { title: "Shared at once", rows: rows(["1850C"]), clubIds });
      const names = (r: { data: { clubs: Array<{ name: string }> } }) => r.data.clubs.map(c => c.name);
      const made = await upload([club.id, second.id, club.id]); assert.equal(made.status, 201);
      const url = `/api/sheets/${made.data.id}`;
      assert.equal(names(await owner.browser.request("GET", url)).length, 2);
      const seen = names(await student.browser.request("GET", url)); assert.equal(seen.length, 1); assert.ok(!seen.includes("Second club"));
      const mine = (await student.browser.request("GET", "/api/sheets")).data.filter((s: { id: number }) => s.id === made.data.id);
      assert.equal(mine.length, 1); assert.deepEqual(names({ data: mine[0] }), seen);
      assert.equal((await owner.browser.request("GET", `/api/clubs/${second.id}/sheets`)).data.length, 1);
      // Sharing with a club you don't run is refused as a whole, and nothing is created or changed.
      const count = async () => (await pool.query("select count(*)::int as n from sheets")).rows[0].n, before = await count();
      assert.equal((await upload([club.id], student)).status, 403);
      assert.equal((await upload([second.id], mentor)).status, 404);
      assert.equal(await count(), before);
      assert.equal((await owner.browser.request("POST", `${url}/share`, { clubIds: [club.id, 999999] })).status, 404);
      assert.equal(names(await owner.browser.request("GET", url)).length, 2);
      // Untagging one club hides it there only; deleting a club leaves the sheet.
      assert.equal((await owner.browser.request("POST", `${url}/share`, { clubIds: [second.id] })).status, 200);
      assert.equal((await student.browser.request("GET", url)).status, 404);
      assert.equal((await owner.browser.request("DELETE", `/api/clubs/${second.id}`, { confirmName: "Second club" })).status, 200);
      assert.deepEqual(names(await owner.browser.request("GET", url)), []);
      assert.equal((await owner.browser.request("DELETE", url)).status, 200);
    });

    await t.test("progress: a tick-off or an accepted submission marks an item done; staff see each student's count (D43)", async () => {
      assert.equal((await student.browser.request("PUT", `/api/sheets/${sheetId}/items/${manualItem}/check`)).status, 200);
      assert.equal((await student.browser.request("PUT", `/api/sheets/${sheetId}/items/${manualItem}/check`)).status, 200, "idempotent");
      const { rows: [profile] } = await pool.query(`insert into user_cf_profiles(user_id,handle,handle_lower,active) values($1,'sam','sam',true) returning id`, [student.id]);
      await pool.query(`insert into user_cf_submissions(profile_id,submission_id,problem_key,contest_id,problem_contest_id,problem_index,problem_name,problem_rating,
        problem_type,created_at,participant_type,verdict,language,testset,passed_test_count,time_consumed_millis,memory_consumed_bytes)
        values($1,1,'c:1850:D',1850,1850,'D','Balanced Round',900,'PROGRAMMING',now(),'PRACTICE','OK','C++17','TESTS',1,15,1024)`, [profile.id]);
      const mine = await student.browser.request("GET", `/api/sheets/${sheetId}`);
      assert.deepEqual(mine.data.items.map((i: { done: boolean }) => i.done), [false, true, true, false]);
      assert.equal((await mentor.browser.request("GET", `/api/sheets/${sheetId}`)).data.items.filter((i: { done: boolean }) => i.done).length, 0, "done is per viewer");
      const progress = await mentor.browser.request("GET", `/api/clubs/${club.id}/sheets/${sheetId}/progress`);
      assert.deepEqual(progress.data.students.map((s: { userId: number; done: number; total: number }) => [s.userId, s.done, s.total]), [[student.id, 2, 4]]);
      assert.equal((await student.browser.request("GET", `/api/clubs/${club.id}/sheets/${sheetId}/progress`)).status, 403);
      assert.equal((await student.browser.request("PUT", `/api/sheets/${sheetId}/items/${cfItem + 9999}/check`)).status, 404);
      assert.equal((await student.browser.request("DELETE", `/api/sheets/${sheetId}/items/${manualItem}/check`)).status, 200);
      assert.equal((await student.browser.request("GET", `/api/sheets/${sheetId}`)).data.items[2].done, false);
    });

    await t.test("leaving the club hides the sheet and the student's progress (D18, D39)", async () => {
      assert.equal((await student.browser.request("POST", `/api/clubs/${club.id}/leave`)).status, 200);
      assert.equal((await student.browser.request("GET", `/api/sheets/${sheetId}`)).status, 404);
      const progress = await mentor.browser.request("GET", `/api/clubs/${club.id}/sheets/${sheetId}/progress`);
      assert.deepEqual(progress.data.students, []);
    });

    await t.test("consistency is the caller's own and follows their training time zone (D40, D41)", async () => {
      const response = await student.browser.request("GET", "/api/sheets/consistency");
      assert.equal(response.status, 200);
      assert.equal(response.data.timeZone, "UTC");
      assert.equal(response.data.timeZoneFromGoal, false);
      assert.equal(response.data.heatmap.length, 182);
      assert.equal(response.data.streak, 1, "today's accepted submission");
      // 23:30 in India is 18:00 UTC: it counts on the Indian date, and a repeat AC of the same problem counts once.
      await pool.query(`insert into training_goals(user_id,target_rating,deadline,daily_minutes,training_days,intensity,focus,progression,time_zone)
        values($1,1400,'2027-06-01',60,'[1,2,3,4,5]','standard','balanced','adaptive','Asia/Kolkata')`, [student.id]);
      const { rows: [profile] } = await pool.query("select id from user_cf_profiles where user_id=$1", [student.id]);
      await pool.query(`update user_cf_submissions set created_at='2026-12-10T18:00:00Z' where profile_id=$1`, [profile.id]);
      await pool.query(`insert into user_cf_submissions(profile_id,submission_id,problem_key,contest_id,problem_contest_id,problem_index,problem_name,problem_rating,
        problem_type,created_at,participant_type,verdict,language,testset,passed_test_count,time_consumed_millis,memory_consumed_bytes)
        values($1,2,'c:1850:D',1850,1850,'D','Balanced Round',900,'PROGRAMMING','2026-12-11T05:00:00Z','PRACTICE','OK','C++17','TESTS',1,15,1024)`, [profile.id]);
      const service = createSheetService(pool, () => new Date("2026-12-11T20:00:00Z")); // 01:30 on 12 Dec in India
      const stats = await service.consistency(student.id);
      assert.equal(stats.timeZone, "Asia/Kolkata");
      assert.equal(stats.today, "2026-12-12");
      assert.deepEqual(stats.heatmap.filter(h => h.count > 0), [{ day: "2026-12-10", count: 1 }]);
      assert.equal(stats.streak, 0, "the last practice day was two days ago");
      const bodies = [await owner.browser.request("GET", `/api/clubs/${club.id}`), await owner.browser.request("GET", `/api/clubs/${club.id}/students`)];
      assert(bodies.every(b => !b.text.includes("heatmap") && !b.text.includes("streak")), "no club route serves consistency");
    });

    await t.test("limits and ownership: 50 sheets per account; only the owner renames or deletes", async () => {
      const { rows: [{ n }] } = await pool.query<{ n: number }>("select count(*)::int as n from sheets where owner_id=$1", [outsider.id]);
      await pool.query(`insert into sheets(owner_id,title) select $1, 'filler '||g from generate_series(1,$2) g`, [outsider.id, SHEET_LIMITS.sheetsPerAccount - n]);
      assert.equal((await outsider.browser.request("POST", "/api/sheets", { title: "One more", rows: rows(["1850C"]) })).status, 409);
      assert.equal((await mentor.browser.request("PATCH", `/api/sheets/${sheetId}`, { title: "DP warm-up, week 1" })).status, 200);
      assert.equal((await mentor.browser.request("DELETE", `/api/sheets/${sheetId}`)).status, 200);
      assert.equal((await mentor.browser.request("GET", `/api/sheets/${sheetId}`)).status, 404);
      const { rows: [{ checks }] } = await pool.query<{ checks: number }>("select count(*)::int as checks from sheet_item_checks");
      assert.equal(checks, 0, "deleting a sheet removes its tick-offs");
    });
  } finally { await api.close(); await fixture.close(); }
});
