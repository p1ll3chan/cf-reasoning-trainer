// C5 mentor home: GET /api/clubs/:clubId/overview. Staff only; built only from data shared with mentors.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { attention, type OverviewStudent } from "../client/src/components/mentor-home";

const base: OverviewStudent = { userId: 1, lead: false, username: "a", name: "A", handle: "h", rating: 1200, open: 0, overdue: 0, today: { submissions: 0, solved: 0, ticks: 0 },
  last7: [], activeDays7: 0, lastActive: "2026-12-20", idleDays: 0, ratingChange30: 0, waitingRequests: 0 };

test("attention: idle, overdue, rating drop, waiting requests and missing handle, nothing for a healthy student", () => {
  assert.deepEqual(attention(base), []);
  assert.deepEqual(attention({ ...base, idleDays: 2, ratingChange30: -39 }), [], "under the thresholds");
  assert.deepEqual(attention({ ...base, idleDays: 4, overdue: 2, ratingChange30: -55, waitingRequests: 1, handle: null }),
    ["no practice for 4 days", "2 overdue assignments", "rating down 55 in 30 days", "1 request waiting", "no Codeforces handle yet"]);
  assert.deepEqual(attention({ ...base, idleDays: null, lastActive: null }), ["no practice in the last 60 days"]);
});

test("club overview: today's practice, idle days, rating change and requests; staff only; private activity excluded", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database;
  const api = await testApi(db.config, db.database);
  const person = async (type: "student" | "faculty" = "student") => { const b = new Browser(api.base, db.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number }; };
  try {
    const owner = await person("faculty"), active = await person(), idle = await person(), outsider = await person();
    const club = (await owner.b.request("POST", "/api/clubs", { name: "Overview Club" })).data;
    for (const s of [active, idle]) {
      const invite = (await owner.b.request("POST", `/api/clubs/${club.id}/invites`, {})).data;
      assert.equal((await s.b.request("POST", "/api/clubs/join", { code: invite.code })).status, 200);
    }
    await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags) values
      ('c:4:A',4,'A','Watermelon','PROGRAMMING',800,true,null,'{}'),('c:71:A',71,'A','Way Too Long Words','PROGRAMMING',800,true,null,'{}')`);
    const profile = async (userId: number, handle: string, rating: number) =>
      (await pool.query("insert into user_cf_profiles(user_id,handle,handle_lower,active,rating) values($1,$2,lower($2::varchar),true,$3) returning id", [userId, handle, rating])).rows[0].id as number;
    const pa = await profile(active.id, "act", 1250), pi = await profile(idle.id, "idl", 1000);
    const sub = (profileId: number, id: number, key: string, verdict: string, at: string) => pool.query(`insert into user_cf_submissions(profile_id,submission_id,problem_key,contest_id,problem_index,problem_name,problem_type,created_at,participant_type,verdict,language,testset,passed_test_count,time_consumed_millis,memory_consumed_bytes)
      values($1,$2,$3,4,'A','x','PROGRAMMING',${at},'PRACTICE',$4,'C++','TESTS',1,1,1)`, [profileId, id, key, verdict]);
    await sub(pa, 1, "c:4:A", "WRONG_ANSWER", "now()"); await sub(pa, 2, "c:4:A", "OK", "now()"); await sub(pa, 3, "c:71:A", "OK", "now()");
    await sub(pi, 4, "c:4:A", "OK", "now()-interval '5 days'");
    // Yesterday: a re-solve and a wrong answer only. Neither is a practice day, as on the student's own page (OV8).
    await sub(pi, 5, "c:4:A", "OK", "now()-interval '1 day'"); await sub(pi, 6, "c:71:A", "WRONG_ANSWER", "now()-interval '1 day'");
    await pool.query("insert into user_cf_rating_changes(profile_id,contest_id,contest_name,rank,old_rating,new_rating,rating_update_at) values($1,1,'r1',1,1060,1000,now()-interval '3 days')", [pi]);
    // A tick on the owner's club sheet counts; a tick on the student's personal sheet (private, D41) does not.
    const shared = (await pool.query("with s as (insert into sheets(owner_id,title) values($1,'Club sheet') returning id) insert into sheet_clubs(sheet_id,club_id) select id,$2 from s returning sheet_id as id", [owner.id, club.id])).rows[0].id;
    const personal = (await pool.query("insert into sheets(owner_id,title) values($1,'Mine') returning id", [idle.id])).rows[0].id;
    const item = async (sheet: number) => (await pool.query("insert into sheet_items(sheet_id,position,url,title) values($1,1,'https://example.com/p','p') returning id", [sheet])).rows[0].id;
    const sharedItem = await item(shared), personalItem = await item(personal);
    await pool.query("insert into sheet_item_checks(item_id,user_id,checked_at) values($1,$2,now()-interval '2 days')", [sharedItem, idle.id]);
    await pool.query("insert into sheet_item_checks(item_id,user_id,checked_at) values($1,$2,now())", [personalItem, idle.id]);
    await idle.b.request("POST", "/api/coach/requests", { clubId: club.id, kind: "request", body: "Please help with greedy problems" });
    const url = `/api/clubs/${club.id}/overview?tz=UTC`;

    await t.test("students and outsiders can't read it; bad time zones are rejected", async () => {
      assert.equal((await active.b.request("GET", url)).status, 403);
      assert.equal((await outsider.b.request("GET", url)).status, 404);
      assert.equal((await owner.b.request("GET", `/api/clubs/${club.id}/overview?tz=Mars%2FOlympus`)).status, 400);
    });

    await t.test("numbers for each student", async () => {
      const r = await owner.b.request("GET", url);
      assert.equal(r.status, 200);
      const byName = (id: number) => r.data.students.find((s: { userId: number }) => s.userId === id);
      const a = byName(active.id), i = byName(idle.id);
      assert.deepEqual(a.today, { submissions: 3, solved: 2, ticks: 0 });
      assert.equal(a.idleDays, 0); assert.equal(a.activeDays7, 1);
      assert.deepEqual(i.today, { submissions: 0, solved: 0, ticks: 0 }, "the personal-sheet tick today is not counted");
      assert.equal(i.idleDays, 2, "the club-sheet tick two days ago is the last activity");
      assert.equal(i.activeDays7, 2, "the re-solve and wrong-answer day doesn't count");
      assert.equal(i.ratingChange30, -60);
      assert.equal(i.waitingRequests, 1);
      assert.deepEqual(r.data.totals, { students: 2, practisedToday: 1, solvedToday: 2, idle3: 0, overdue: 0, waitingRequests: 1 });
      const keys = JSON.stringify(r.data);
      for (const hidden of ["streak", "plan", "profileId", "assignments\"", "heatmap"]) assert.ok(!keys.includes(hidden), `no ${hidden} in the overview`);
    });

    await t.test("the lead activity view uses the same practice days", async () => {
      const r = await owner.b.request("GET", `/api/clubs/${club.id}/activity?tz=UTC`);
      assert.equal(r.status, 200);
      const i = r.data.students.find((s: { userId: number }) => s.userId === idle.id);
      assert.equal(i.activeDays7, 2); assert.equal(i.solved7, 1, "the re-solve is not a new solve");
    });

    await t.test("a student who leaves drops out", async () => {
      assert.equal((await idle.b.request("POST", `/api/clubs/${club.id}/leave`)).status, 200);
      const r = await owner.b.request("GET", url);
      assert.deepEqual(r.data.students.map((s: { userId: number }) => s.userId), [active.id]);
    });
  } finally { await api.close(); await db.close(); }
});
