// C1 clubs (docs/CLUB_PLATFORM_PLAN.md D9-D32): access guard, invite lifecycle, roles and
// the last-owner rule, privacy of student data, assignments, threads and limits.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";

type Account = { browser: Browser; id: number; username: string; email: string };

test("C1 clubs: roles, invites, privacy, assignments and limits", { timeout: 240_000 }, async t => {
  const fixture = await testDatabase(); const { pool } = fixture.database;
  const api = await testApi(fixture.config, fixture.database);
  const responses: string[] = [];   // every /api/clubs response body, checked for emails (D15)
  const account = async (name: string, type: "student" | "faculty" = "student"): Promise<Account> => {
    const browser = new Browser(api.base, fixture.config.APP_ORIGIN);
    const { input, response } = await browser.register(type);
    await pool.query("update users set name=$1 where id=$2", [name, response.data.user.id]);
    return { browser, id: response.data.user.id, username: input.username, email: input.email };
  };
  const call = async (who: Account, method: string, route: string, body?: unknown) => {
    const result = await who.browser.request(method, route, body);
    if (route.startsWith("/api/clubs")) responses.push(result.text);
    return result;
  };
  try {
    await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url) values
      ('c:1850:C',1850,'C','Word on the Paper','PROGRAMMING',800,true,'https://codeforces.com/problemset/problem/1850/C'),
      ('c:1850:D',1850,'D','Balanced Round','PROGRAMMING',900,true,'https://codeforces.com/problemset/problem/1850/D')`);
    const owner = await account("Olive Owner", "faculty"), mentor = await account("Milo Mentor", "faculty"), student = await account("Sam Student"),
      other = await account("Ola Other"), outsider = await account("Out Sider");
    // A private daily pick with a skill reason (C2 R7): no club route may ever return it.
    const privateReason = "dp skill 1111 (from 9 attempts) vs problem 900: private-reason-marker";
    await pool.query(`insert into training_assignments(user_id,day,problem_key,rating,purpose,priority,planned_minutes,thinking_budget_minutes,strategy,reason)
      values($1,'2026-12-01','c:1850:D',900,'growth',1,30,20,'skill',$2)`, [student.id, privateReason]);
    let clubId = 0, code = "";

    await t.test("create a club; the creator is its owner; student accounts can't create clubs (C7 D59)", async () => {
      const refused = await call(student, "POST", "/api/clubs", { name: "Student-made club" });
      assert.deepEqual([refused.status, refused.data.message], [403, "Only faculty accounts can create clubs. Join your club with its invite code instead."]);
      const created = await call(owner, "POST", "/api/clubs", { name: "Greenwood High CP Club" });
      assert.equal(created.status, 201);
      clubId = created.data.id;
      const mine = await call(owner, "GET", "/api/clubs");
      assert.deepEqual(mine.data.map((c: { name: string; role: string }) => [c.name, c.role]), [["Greenwood High CP Club", "owner"]]);
    });

    await t.test("invite codes: shown once, hashed, student-only, with clear errors (D10, D13, D22, D28)", async () => {
      const made = await call(owner, "POST", `/api/clubs/${clubId}/invites`, {});
      assert.equal(made.status, 201);
      code = made.data.code;
      assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      const listed = await call(owner, "GET", `/api/clubs/${clubId}/invites`);
      assert.equal(listed.text.includes(code.replaceAll("-", "")), false, "listing never returns the code");
      assert.equal(JSON.stringify((await pool.query("select code_hash from club_invites")).rows).includes(code.replaceAll("-", "")), false, "stored hashed");
      assert.equal((await call(student, "POST", `/api/clubs/${clubId}/invites`, {})).status, 404, "non-member cannot see the club at all");

      const preview = await call(student, "POST", "/api/clubs/join/preview", { code: code.toLowerCase() });
      assert.deepEqual([preview.status, preview.data.clubName, preview.data.mentorCount], [200, "Greenwood High CP Club", 1]);
      assert.equal((await call(student, "POST", "/api/clubs/join", { code, role: "mentor" })).status, 400, "a role can't be requested");
      assert.equal((await call(student, "POST", "/api/clubs/join", { code })).data.joined, true);
      assert.equal((await call(other, "POST", "/api/clubs/join", { code })).status, 200);
      // C7 D60: a faculty account can't use a student code; mentors join with an owner-issued mentor code.
      const wrong = await call(mentor, "POST", "/api/clubs/join", { code });
      assert.deepEqual([wrong.status, wrong.data.message], [403, "This is a student code. Ask the club owner for a mentor code."]);
      const mentorCode = await call(owner, "POST", `/api/clubs/${clubId}/invites`, { role: "mentor" });
      assert.deepEqual([mentorCode.status, mentorCode.data.role], [201, "mentor"]);
      const notFaculty = await call(outsider, "POST", "/api/clubs/join", { code: mentorCode.data.code });
      assert.deepEqual([notFaculty.status, notFaculty.data.message], [403, "This is a mentor code. Mentors use a faculty account."]);
      assert.equal((await call(mentor, "POST", "/api/clubs/join/preview", { code: mentorCode.data.code })).data.role, "mentor");
      assert.equal((await call(mentor, "POST", "/api/clubs/join", { code: mentorCode.data.code })).status, 200);
      assert.equal((await call(owner, "DELETE", `/api/clubs/${clubId}/invites/${mentorCode.data.id}`)).status, 200);
      const { rows } = await pool.query("select user_id,role from club_memberships where club_id=$1 order by user_id", [clubId]);
      assert.deepEqual(rows.filter(r => r.role === "owner").map(r => r.user_id), [owner.id], "a code never grants owner");
      assert.deepEqual(rows.filter(r => r.role === "mentor").map(r => r.user_id), [mentor.id]);
      assert.equal(rows.filter(r => r.role === "student").length, 2);

      const bad = await call(outsider, "POST", "/api/clubs/join", { code: "AAAA-AAAA-AAA" });
      assert.deepEqual([bad.status, bad.data.message], [400, "We don't recognise that code. Check it and try again."]);
      const unknown = await call(outsider, "POST", "/api/clubs/join", { code: "AAAA-AAAA-AAAA" });
      assert.deepEqual([unknown.status, unknown.data.message], [404, "We don't recognise that code. Check it and try again."]);
      const expiring = await call(owner, "POST", `/api/clubs/${clubId}/invites`, { expiresInDays: 1 });
      await pool.query("update club_invites set expires_at=now()-interval '1 minute' where id=$1", [expiring.data.id]);
      const expired = await call(outsider, "POST", "/api/clubs/join", { code: expiring.data.code });
      assert.deepEqual([expired.status, expired.data.message], [410, "This code no longer works. Ask your club owner for a new one."]);
      assert.equal((await call(owner, "DELETE", `/api/clubs/${clubId}/invites/${made.data.id}`)).status, 200);
      assert.equal((await call(outsider, "POST", "/api/clubs/join", { code })).status, 410, "a revoked code no longer works");
    });

    await t.test("the role matrix holds; staff roles need faculty accounts (D16, C7 D60)", async () => {
      assert.equal((await call(student, "PATCH", `/api/clubs/${clubId}/members/${student.id}`, { role: "mentor" })).status, 403, "students can't change roles");
      assert.equal((await call(owner, "PATCH", `/api/clubs/${clubId}/members/${mentor.id}`, { role: "mentor" })).status, 200);
      const promote = await call(owner, "PATCH", `/api/clubs/${clubId}/members/${student.id}`, { role: "mentor" });
      assert.deepEqual([promote.status, promote.data.message], [409, "Only faculty accounts can be mentors or owners. Make this student club lead instead."]);
      assert.equal((await call(owner, "PATCH", `/api/clubs/${clubId}/members/${mentor.id}`, { role: "student" })).status, 409, "faculty can't be a student");
      assert.equal((await call(student, "GET", `/api/clubs/${clubId}/members`)).status, 403, "students don't see the roster");
      const roster = await call(mentor, "GET", `/api/clubs/${clubId}/members`);
      assert.equal(roster.status, 200);
      assert.deepEqual(Object.keys(roster.data[0]).sort(), ["joinedAt", "lead", "name", "rating", "role", "userId", "username"]);
      assert.equal((await call(mentor, "PATCH", `/api/clubs/${clubId}/members/${student.id}`, { role: "mentor" })).status, 403, "mentors can't promote");
      assert.equal((await call(mentor, "GET", `/api/clubs/${clubId}/students/${owner.id}/summary`)).status, 404, "mentors never see staff data");
      assert.equal((await call(student, "GET", `/api/clubs/${clubId}/students/${other.id}/summary`)).status, 403);
      assert.equal((await call(outsider, "GET", `/api/clubs/${clubId}`)).status, 404, "non-members get 404, not 403");
    });

    await t.test("mentor sees a student's Codeforces summary; non-members and removed students don't (D14)", async () => {
      const { rows: [profile] } = await pool.query(`insert into user_cf_profiles(user_id,handle,handle_lower,active,rating,max_rating,last_synced_at)
        values($1,'sam_cf','sam_cf',true,1234,1300,now()) returning id`, [student.id]);
      await pool.query(`insert into user_cf_rating_changes(profile_id,contest_id,contest_name,rank,old_rating,new_rating,rating_update_at)
        values($1,1850,'Round 1850',100,1200,1234,now())`, [profile.id]);
      await pool.query(`insert into user_cf_submissions(profile_id,submission_id,problem_key,contest_id,problem_contest_id,problem_index,problem_name,problem_rating,
        problem_type,created_at,participant_type,verdict,language,testset,passed_test_count,time_consumed_millis,memory_consumed_bytes)
        values($1,1,'c:1850:C',1850,1850,'C','Word on the Paper',800,'PROGRAMMING',now(),'PRACTICE','OK','C++17','TESTS',10,15,1024)`, [profile.id]);
      const summary = await call(mentor, "GET", `/api/clubs/${clubId}/students/${student.id}/summary`);
      assert.equal(summary.status, 200);
      assert.deepEqual([summary.data.student.rating, summary.data.ratingHistory.length, summary.data.recentSubmissions[0].problemKey], [1234, 1, "c:1850:C"]);
      assert.equal("profileId" in summary.data.student, false);
      assert.equal((await call(outsider, "GET", `/api/clubs/${clubId}/students/${student.id}/summary`)).status, 404);
      const noHandle = await call(mentor, "GET", `/api/clubs/${clubId}/students/${other.id}/summary`);
      assert.deepEqual([noHandle.data.student.rating, noHandle.data.ratingHistory], [null, []], "no handle is null, never a 0 rating");
    });

    await t.test("club leads: staff set the flag; leads see activity, never details (C7 D61, D62)", async () => {
      assert.equal((await call(student, "PUT", `/api/clubs/${clubId}/members/${student.id}/lead`, { lead: true })).status, 403, "students can't make leads");
      assert.equal((await call(student, "GET", `/api/clubs/${clubId}/activity`)).status, 403, "not a lead yet");
      assert.equal((await call(mentor, "PUT", `/api/clubs/${clubId}/members/${student.id}/lead`, { lead: true })).status, 200);
      assert.equal((await call(owner, "PUT", `/api/clubs/${clubId}/members/${mentor.id}/lead`, { lead: true })).status, 404, "only students can be leads");
      assert.equal((await call(student, "GET", "/api/clubs")).data[0].lead, true);
      const view = await call(student, "GET", `/api/clubs/${clubId}/activity?tz=UTC`);
      assert.equal(view.status, 200);
      assert.deepEqual(view.data.students.map((s: { name: string }) => s.name).sort(), ["Ola Other", "Sam Student"]);
      assert.deepEqual(Object.keys(view.data.students[0]).sort(), ["activeDays7", "assignmentsDone", "assignmentsTotal", "lead", "name", "sheetTicks7", "solved7", "userId", "username"]);
      for (const leak of ["rating", "handle", "sam_cf", "verdict", "problemKey"]) assert.equal(view.text.includes(leak), false, leak);
      // A lead is still a student: no roster, no summaries, no assigning.
      assert.equal((await call(student, "GET", `/api/clubs/${clubId}/members`)).status, 403);
      assert.equal((await call(student, "GET", `/api/clubs/${clubId}/students/${other.id}/summary`)).status, 403);
      assert.equal((await call(student, "POST", `/api/clubs/${clubId}/assignments`, { problemKey: "c:1850:C", students: "all" })).status, 403);
      const profile = await call(mentor, "GET", `/api/clubs/${clubId}/students/${student.id}/summary`);
      assert.equal(profile.data.student.lead, true, "mentors still see the lead's own data");
      assert.deepEqual(profile.data.topics, []);
      assert.deepEqual(profile.data.assignments, { total: 0, done: 0, overdue: 0 });
      assert.equal((await call(owner, "PUT", `/api/clubs/${clubId}/members/${student.id}/lead`, { lead: false })).status, 200);
      assert.equal((await call(student, "GET", `/api/clubs/${clubId}/activity`)).status, 403, "undone");
    });

    await t.test("a same-club mentor still cannot reach the student's private routes (D12)", async () => {
      const note = await call(student, "POST", "/api/notes", { title: "Private", body: "Only mine" });
      assert.equal((await mentor.browser.request("GET", `/api/notes/${note.data.id}`)).status, 404);
      const { rows: [assignment] } = await pool.query(`insert into training_assignments(user_id,day,problem_key,rating,purpose,priority,planned_minutes,thinking_budget_minutes,status)
        values($1,current_date,'c:1850:C',1200,'growth',1,30,20,'completed') returning id`, [student.id]);
      assert.equal((await mentor.browser.request("GET", `/api/training/assignments/${assignment.id}/debrief`)).status, 404);
      assert.equal((await mentor.browser.request("GET", "/api/training/overview")).text.includes("Only mine"), false);
    });

    let assignmentId = 0;
    await t.test("assign to all students; status comes from ticks and imported accepted submissions (D17, D30)", async () => {
      const lookup = await call(mentor, "GET", `/api/clubs/${clubId}/problems/lookup?q=${encodeURIComponent("https://codeforces.com/contest/1850/problem/C")}`);
      assert.deepEqual([lookup.status, lookup.data.name, lookup.data.rating], [200, "Word on the Paper", 800]);
      assert.equal((await call(mentor, "GET", `/api/clubs/${clubId}/problems/lookup?q=9999Z`)).status, 404);
      assert.equal((await call(mentor, "POST", `/api/clubs/${clubId}/assignments`, { problemKey: "c:404:Z", students: "all" })).status, 400);
      assert.equal((await call(mentor, "POST", `/api/clubs/${clubId}/assignments`, { problemKey: "c:1850:C", students: [owner.id] })).status, 400, "only students");
      const made = await call(mentor, "POST", `/api/clubs/${clubId}/assignments`, { problemKey: "c:1850:C", students: "all", dueOn: "2020-01-01" });
      assert.deepEqual([made.status, made.data.assigned], [201, 2]);
      const mine = await call(student, "GET", `/api/clubs/${clubId}/assignments`);
      assert.equal(mine.data.assignments.length, 1, "a student sees only their own");
      assert.deepEqual([mine.data.assignments[0].done, mine.data.assignments[0].autoDone], [true, true], "the imported accepted submission counts");
      assert.ok(mine.data.lastSyncedAt);
      const theirs = await call(other, "GET", `/api/clubs/${clubId}/assignments`);
      assignmentId = theirs.data.assignments[0].id;
      assert.equal(theirs.data.assignments[0].done, false);
      const table = await call(mentor, "GET", `/api/clubs/${clubId}/students`);
      assert.deepEqual(table.data.map((s: { name: string; overdue: number }) => [s.name, s.overdue]), [["Ola Other", 1], ["Sam Student", 0]], "sorted by overdue");
      assert.equal((await call(mentor, "PATCH", `/api/clubs/${clubId}/assignments/${assignmentId}`, { done: true })).status, 403);
      assert.equal((await call(other, "PATCH", `/api/clubs/${clubId}/assignments/${assignmentId}`, { done: true })).status, 200);
      assert.equal((await call(other, "GET", `/api/clubs/${clubId}/assignments`)).data.assignments[0].done, true);
    });

    await t.test("threads: two-way comments, 'new' marker, and no access to another student's thread (D32)", async () => {
      assert.equal((await call(mentor, "POST", `/api/clubs/${clubId}/assignments/${assignmentId}/comments`, { body: "Try the sample by hand first." })).status, 201);
      assert.equal((await call(other, "GET", `/api/clubs/${clubId}/assignments`)).data.assignments[0].hasNew, true);
      const thread = await call(other, "GET", `/api/clubs/${clubId}/assignments/${assignmentId}/comments`);
      assert.deepEqual(thread.data.map((c: { authorName: string }) => c.authorName), ["Milo Mentor"]);
      assert.equal((await call(other, "GET", `/api/clubs/${clubId}/assignments`)).data.assignments[0].hasNew, false, "reading clears the marker");
      assert.equal((await call(other, "POST", `/api/clubs/${clubId}/assignments/${assignmentId}/comments`, { body: "Got it, thanks!" })).status, 201);
      assert.equal((await call(student, "GET", `/api/clubs/${clubId}/assignments/${assignmentId}/comments`)).status, 404, "another student's thread");
      const empty = await call(other, "POST", `/api/clubs/${clubId}/assignments/${assignmentId}/comments`, { body: "   " });
      assert.deepEqual([empty.status, empty.data.message], [400, "Write a comment first"]);
    });

    await t.test("removal hides a student's work until they rejoin (D18)", async () => {
      assert.equal((await call(mentor, "DELETE", `/api/clubs/${clubId}/members/${other.id}`)).status, 200);
      assert.equal((await call(mentor, "GET", `/api/clubs/${clubId}/assignments`)).data.assignments.some((a: { studentId: number }) => a.studentId === other.id), false);
      assert.equal((await call(mentor, "GET", `/api/clubs/${clubId}/students/${other.id}/summary`)).status, 404);
      assert.equal((await call(other, "GET", `/api/clubs/${clubId}/assignments`)).status, 404);
      const fresh = await call(owner, "POST", `/api/clubs/${clubId}/invites`, {});
      assert.equal((await call(other, "POST", "/api/clubs/join", { code: fresh.data.code })).status, 200);
      const back = await call(other, "GET", `/api/clubs/${clubId}/assignments/${assignmentId}/comments`);
      assert.equal(back.data.length, 2, "history comes back on rejoin");
      assert.equal((await call(mentor, "DELETE", `/api/clubs/${clubId}/members/${owner.id}`)).status, 403, "mentors can't remove the owner");
    });

    await t.test("the last owner can't leave or be demoted; racing demotions keep an owner (D11)", async () => {
      assert.equal((await call(owner, "POST", `/api/clubs/${clubId}/leave`)).status, 409);
      assert.equal((await call(owner, "PATCH", `/api/clubs/${clubId}/members/${owner.id}`, { role: "mentor" })).status, 409);
      assert.equal((await call(owner, "PATCH", `/api/clubs/${clubId}/members/${mentor.id}`, { role: "owner" })).status, 200);
      const [a, b] = await Promise.all([
        call(owner, "PATCH", `/api/clubs/${clubId}/members/${mentor.id}`, { role: "mentor" }),
        call(mentor, "PATCH", `/api/clubs/${clubId}/members/${owner.id}`, { role: "mentor" }),
      ]);
      // The loser is refused either by the role re-check (403, already demoted) or by the owner count (409).
      assert.deepEqual([a.status, b.status].filter(status => status === 200).length, 1);
      assert.ok([a.status, b.status].every(status => [200, 403, 409].includes(status)));
      assert.equal(Number((await pool.query("select count(*)::int as n from club_memberships where club_id=$1 and role='owner'", [clubId])).rows[0].n), 1);
    });

    await t.test("limits: owned clubs and active codes (D19)", async () => {
      const founder = await account("Fay Founder", "faculty");
      for (let i = 1; i <= 5; i++) assert.equal((await call(founder, "POST", "/api/clubs", { name: `Club ${i}` })).status, 201);
      const sixth = await call(founder, "POST", "/api/clubs", { name: "Club 6" });
      assert.deepEqual([sixth.status, sixth.data.message], [409, "You already own 5 clubs, the most allowed."]);
      const club = (await call(founder, "GET", "/api/clubs")).data[0].id;
      for (let i = 0; i < 10; i++) assert.equal((await call(founder, "POST", `/api/clubs/${club}/invites`, {})).status, 201);
      assert.equal((await call(founder, "POST", `/api/clubs/${club}/invites`, {})).status, 409);
    });

    await t.test("who can see my data; deleting a club needs its name and keeps personal data (D29, D31)", async () => {
      const share = await call(student, "GET", "/api/clubs/sharing");
      assert.equal(share.data.sharesData, true);
      const { rows: staffRows } = await pool.query(`select u.name from club_memberships m join users u on u.id=m.user_id
        where m.club_id=$1 and m.role in ('owner','mentor') order by u.name`, [clubId]);
      assert.deepEqual(share.data.clubs[0].staff.map((s: { name: string }) => s.name).sort(), staffRows.map(r => r.name));
      assert.ok(staffRows.length >= 1);
      const owners = await pool.query("select user_id from club_memberships where club_id=$1 and role='owner'", [clubId]);
      const theOwner = [owner, mentor].find(a => a.id === owners.rows[0].user_id)!;
      assert.equal((await call(theOwner, "DELETE", `/api/clubs/${clubId}`, { confirmName: "wrong" })).status, 400);
      assert.equal((await call(theOwner, "DELETE", `/api/clubs/${clubId}`, { confirmName: "Greenwood High CP Club" })).status, 200);
      assert.equal(Number((await pool.query("select count(*)::int as n from club_assignments where club_id=$1", [clubId])).rows[0].n), 0, "club rows cascade");
      assert.equal(Number((await pool.query("select count(*)::int as n from user_cf_submissions")).rows[0].n), 1, "personal Codeforces data untouched");
      assert.equal((await call(student, "GET", "/api/clubs/sharing")).data.sharesData, false);
    });

    await t.test("no training reason appears in any club response (C2 R7)", () => {
      assert.equal(responses.some(text => text.includes("private-reason-marker") || text.includes('"reason"')), false);
    });

    await t.test("no email address appears in any club response (D15)", () => {
      assert.ok(responses.length > 40);
      for (const who of [owner, mentor, student, other, outsider]) {
        assert.equal(responses.some(text => text.includes(who.email)), false, who.username);
      }
    });
  } finally { await api.close(); await fixture.close(); }
});

test("C1 clubs: joining is rate-limited (D13)", { timeout: 120_000 }, async () => {
  const fixture = await testDatabase();
  const api = await testApi(fixture.config, fixture.database);
  try {
    const browser = new Browser(api.base, fixture.config.APP_ORIGIN); await browser.register();
    let last = 0;
    for (let i = 0; i < 21; i++) last = (await browser.request("POST", "/api/clubs/join", { code: "AAAA-AAAA-AAAA" })).status;
    assert.equal(last, 429);
  } finally { await api.close(); await fixture.close(); }
});
