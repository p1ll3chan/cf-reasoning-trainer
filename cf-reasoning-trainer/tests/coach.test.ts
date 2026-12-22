// S2 coach requests: students ask their club's coaches; coaches get a weekly digest and reply.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { weekStart } from "../server/coach/service";

test("weekStart: Monday 00:00 UTC of the same week", () => {
  assert.equal(weekStart(new Date("2026-12-20T23:59:00Z")).toISOString(), "2026-12-14T00:00:00.000Z", "a Sunday belongs to the week that began Monday");
  assert.equal(weekStart(new Date("2026-12-21T00:00:00Z")).toISOString(), "2026-12-21T00:00:00.000Z");
  assert.equal(weekStart(new Date("2026-12-16T12:00:00Z")).toISOString(), "2026-12-14T00:00:00.000Z");
});

test("coach requests: send, weekly digest, reply, privacy", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database;
  const api = await testApi(db.config, db.database);
  const person = async (type: "student" | "faculty" = "student") => { const b = new Browser(api.base, db.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number }; };
  try {
    const coach = await person("faculty"), student = await person(), outsider = await person();
    const club = (await coach.b.request("POST", "/api/clubs", { name: "Request Club" })).data;
    const invite = (await coach.b.request("POST", `/api/clubs/${club.id}/invites`, {})).data;
    assert.equal((await student.b.request("POST", "/api/clubs/join", { code: invite.code })).status, 200);
    await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags) values ('c:4:A',4,'A','Watermelon','PROGRAMMING',800,true,'https://codeforces.com/problemset/problem/4/A','{math}')`);

    await t.test("only members can send; input is validated", async () => {
      assert.equal((await outsider.b.request("POST", "/api/coach/requests", { clubId: club.id, kind: "request", body: "Please help me" })).status, 404);
      assert.equal((await student.b.request("POST", "/api/coach/requests", { clubId: club.id, kind: "rant", body: "Please help me" })).status, 400);
      assert.equal((await student.b.request("POST", "/api/coach/requests", { clubId: club.id, kind: "request", body: "hi" })).status, 400);
      const sent = await student.b.request("POST", "/api/coach/requests", { clubId: club.id, kind: "request", body: "Could we get a week of DP around 1200?", problemKey: "c:4:A" });
      assert.equal(sent.status, 201);
      assert.equal(new Date(sent.data.digestAt).getUTCDay(), 1, "delivered on a Monday");
    });

    await t.test("this week's request is upcoming, last week's is in the digest and counted in notifications", async () => {
      await pool.query(`insert into coach_requests(club_id,student_id,kind,body,created_at) values($1,$2,'suggestion','Friday Blitz nights please', now() - interval '8 days')`, [club.id, student.id]);
      const inbox = (await coach.b.request("GET", `/api/clubs/${club.id}/coach-requests`)).data;
      assert.deepEqual(inbox.rows.map((r: { kind: string; inDigest: boolean }) => [r.kind, r.inDigest]).sort(), [["request", false], ["suggestion", true]]);
      assert.equal(inbox.rows.find((r: { kind: string }) => r.kind === "request").problemName, "Watermelon");
      assert.equal((await coach.b.request("GET", "/api/coach/notifications")).data.coachDigest, 1);
      assert.equal((await student.b.request("GET", "/api/coach/notifications")).data.coachDigest, 0, "students get no digest");
      assert.equal((await student.b.request("GET", `/api/clubs/${club.id}/coach-requests`)).status, 403, "students can't read the inbox");
      assert.equal((await outsider.b.request("GET", `/api/clubs/${club.id}/coach-requests`)).status, 404);
    });

    await t.test("a coach replies; the student sees it once as new", async () => {
      const inbox = (await coach.b.request("GET", `/api/clubs/${club.id}/coach-requests`)).data;
      const target = inbox.rows.find((r: { inDigest: boolean }) => r.inDigest);
      assert.equal((await student.b.request("POST", `/api/clubs/${club.id}/coach-requests/${target.id}/reply`, { reply: "me" })).status, 403);
      assert.equal((await coach.b.request("POST", `/api/clubs/${club.id}/coach-requests/${target.id}/reply`, { reply: "Yes, from next Friday." })).status, 200);
      assert.equal((await coach.b.request("GET", "/api/coach/notifications")).data.coachDigest, 0);
      assert.equal((await student.b.request("GET", "/api/coach/notifications")).data.newReplies, 1);
      const mine = (await student.b.request("GET", "/api/coach/requests")).data;
      assert.equal(mine.find((r: { id: number }) => r.id === target.id).reply, "Yes, from next Friday.");
      assert.equal((await student.b.request("POST", "/api/coach/requests/seen")).status, 204);
      assert.equal((await student.b.request("GET", "/api/coach/notifications")).data.newReplies, 0);
    });

    await t.test("a student who leaves takes their requests out of the coach's view", async () => {
      assert.equal((await student.b.request("POST", `/api/clubs/${club.id}/leave`)).status, 200);
      assert.equal((await coach.b.request("GET", `/api/clubs/${club.id}/coach-requests`)).data.rows.length, 0);
    });
  } finally { await api.close(); await db.close(); }
});
