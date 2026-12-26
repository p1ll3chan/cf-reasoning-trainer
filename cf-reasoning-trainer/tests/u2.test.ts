// U2-U7 server behaviour against a real disposable Postgres: practice workspace, analytics, settings,
// default sheets, and the club world (chat, opt-in leaderboard, Blitz, contests) with its access rules.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import type { CodeforcesClient } from "../server/codeforces/client";

// Codeforces is never called: every sync attempt fails, so results come only from rows the test inserts.
const offlineCf = new Proxy({}, { get: () => () => { throw new Error("offline"); } }) as unknown as CodeforcesClient;

test("U2-U7: workspace, analytics, settings, default sheets and the club world", { timeout: 240_000 }, async t => {
  const fixture = await testDatabase(); const { pool } = fixture.database;
  const api = await testApi(fixture.config, fixture.database, offlineCf);
  const person = async (type: "student" | "faculty" = "student") => { const b = new Browser(api.base, fixture.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number }; };
  let sid = 1;
  const profile = async (userId: number, handle: string, rating: number) =>
    (await pool.query(`insert into user_cf_profiles(user_id,handle,handle_lower,active,rating) values($1,$2,$4,true,$3) returning id`, [userId, handle, rating, handle.toLowerCase()])).rows[0].id as number;
  const submit = (profileId: number, key: string, verdict: string, when: string) => pool.query(`insert into user_cf_submissions(profile_id,submission_id,problem_key,contest_id,problem_contest_id,problem_index,problem_name,problem_rating,problem_type,created_at,participant_type,verdict,language,testset,passed_test_count,time_consumed_millis,memory_consumed_bytes)
    values($1,$2,$3,1,1,'A','x',1200,'PROGRAMMING',${when},'PRACTICE',$4,'C++17','TESTS',1,15,1024)`, [profileId, sid++, key, verdict]);
  await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags) values
    ('c:900:A',900,'A','Graph Walk','PROGRAMMING',1200,true,'https://codeforces.com/problemset/problem/900/A','{graphs,dfs and similar}'),
    ('c:900:B',900,'B','Dp Steps','PROGRAMMING',1300,true,'https://codeforces.com/problemset/problem/900/B','{dp}'),
    ('c:900:C',900,'C','Graph Again','PROGRAMMING',1300,true,'https://codeforces.com/problemset/problem/900/C','{graphs}'),
    ('c:901:A',901,'A','Race One','PROGRAMMING',1200,true,'https://codeforces.com/problemset/problem/901/A','{math}')`);
  try {
    await t.test("workspace: saves code, notes and samples per student and problem; unknown problems are 404", async () => {
      const { b } = await person(); const other = await person();
      assert.equal((await b.request("GET", "/api/practice/problems/c:1:Z")).status, 404);
      assert.equal((await b.request("GET", "/api/practice/problems/not-a-key")).status, 400);
      const empty = (await b.request("GET", "/api/practice/problems/c:900:A")).data;
      assert.deepEqual([empty.source, empty.notes, empty.samples, empty.solved, empty.problem.tags], ["", "", [], false, ["graphs", "dfs and similar"]]);
      assert.equal((await b.request("PUT", "/api/practice/problems/c:900:A", { notes: "## idea\nBFS", samples: [{ input: "1", output: "1" }] })).status, 200);
      assert.equal((await b.request("PUT", "/api/practice/problems/c:900:A", { source: "int main(){}" })).status, 200);
      const saved = (await b.request("GET", "/api/practice/problems/c:900:A")).data;
      assert.deepEqual([saved.source, saved.notes, saved.samples], ["int main(){}", "## idea\nBFS", [{ input: "1", output: "1" }]], "partial saves keep the other fields");
      assert.equal((await other.b.request("GET", "/api/practice/problems/c:900:A")).data.notes, "", "workspaces are private");
      assert.equal((await b.request("PUT", "/api/practice/problems/c:900:A", { notes: "x".repeat(20001) })).status, 400);
    });

    await t.test("run: samples go through the sandboxed runner, or it says it is unavailable", async () => {
      const { b } = await person();
      const echo = "#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<\"\\n\";}";
      assert.equal((await b.request("POST", "/api/practice/problems/c:900:A/run", { source: echo, samples: [] })).status, 400, "at least one sample");
      const run = (await b.request("POST", "/api/practice/problems/c:900:A/run", { source: echo, samples: [{ input: "2 3\n", output: "5\n" }, { input: "1 1", output: "3" }] })).data;
      if (run.status === "judged") { assert.equal(run.verdict, "wrong_answer"); assert.equal(run.passed, 1); assert.equal(run.total, 2); }
      else assert.equal(run.status, "unavailable");
      assert.equal((await b.request("GET", "/api/practice/problems/c:900:A")).data.source, echo, "a run saves the code");
    });

    await t.test("analytics: null without a handle; real series, and a goal the estimate can use, with one", async () => {
      const { b, id } = await person();
      assert.equal((await b.request("GET", "/api/practice/analytics")).data, null);
      const p = await profile(id, "Trend_Student", 1150);
      for (const [i, r] of [[1, 1000], [2, 1050], [3, 1100], [4, 1150]] as const)
        await pool.query(`insert into user_cf_rating_changes(profile_id,contest_id,contest_name,rank,old_rating,new_rating,rating_update_at) values($1,$2,'Round',100,0,$3,now()-($4::int*interval '10 days'))`, [p, 2000 + i, r, 5 - i]);
      await submit(p, "c:900:A", "WRONG_ANSWER", "now()-interval '2 days'"); await submit(p, "c:900:A", "OK", "now()-interval '1 day'");
      await pool.query(`insert into training_goals(user_id,target_rating,deadline,daily_minutes,training_days,intensity,focus,progression,time_zone)
        values($1,1500,current_date+60,60,'[1,2,3,4,5]','standard','balanced','adaptive','UTC')`, [id]);
      const a = (await b.request("GET", "/api/practice/analytics")).data;
      assert.equal(a.history.length, 4); assert.equal(a.solvedTotal, 1); assert.equal(a.last30.solved, 1); assert.equal(a.daily.length, 30);
      assert.deepEqual(a.verdicts.map((v: { verdict: string }) => v.verdict).sort(), ["OK", "WRONG_ANSWER"]);
      assert.equal("projection" in a, false, "the only forecast is the tested goal estimate");
      assert.equal((await b.request("GET", `/api/training/goal-odds?target=${a.target}&deadline=${a.deadline}`)).data.status, "ok");
    });

    await t.test("settings: appearance is validated; focus tags need a goal; a focus set holds only unsolved tagged problems", async () => {
      const { b, id } = await person();
      assert.deepEqual((await b.request("GET", "/api/practice/appearance")).data, { accent: "pink", wallpaper: "none", mode: "light" });
      assert.equal((await b.request("PUT", "/api/practice/appearance", { accent: "violet", wallpaper: "lambda" })).status, 200);
      assert.equal((await b.request("PUT", "/api/practice/appearance", { accent: "red; background:url(x)", wallpaper: "lambda" })).status, 400);
      assert.deepEqual((await b.request("GET", "/api/practice/appearance")).data, { accent: "violet", wallpaper: "lambda", mode: "light" }, "a page from before dark mode can still save");
      assert.equal((await b.request("PUT", "/api/practice/appearance", { accent: "violet", wallpaper: "lambda", mode: "midnight" })).status, 400);
      assert.equal((await b.request("PUT", "/api/practice/appearance", { accent: "violet", wallpaper: "lambda", mode: "dark" })).status, 200);
      assert.equal((await b.request("GET", "/api/practice/appearance")).data.mode, "dark");
      assert.equal((await b.request("PUT", "/api/practice/focus", { tags: ["graphs"] })).status, 409);
      await pool.query(`insert into training_goals(user_id,target_rating,deadline,daily_minutes,training_days,intensity,focus,progression,time_zone)
        values($1,1500,'2027-06-01',60,'[1,2,3,4,5]','standard','balanced','adaptive','UTC')`, [id]);
      assert.deepEqual((await b.request("PUT", "/api/practice/focus", { tags: ["graphs", "graphs", "dp"] })).data, { tags: ["graphs", "dp"] });
      const p = await profile(id, "Focus_Student", 1200);
      await submit(p, "c:900:A", "OK", "now()");
      const set = await b.request("POST", "/api/practice/focus-sets", { tags: ["graphs"], count: 10, low: 1200, high: 1400 });
      assert.equal(set.status, 201); assert.equal(set.data.count, 1, "the solved graph problem is left out");
      const sheet = (await b.request("GET", `/api/sheets/${set.data.id}`)).data;
      assert.deepEqual(sheet.items.map((i: { problemName: string }) => i.problemName), ["Graph Again"]);
      assert.equal((await b.request("POST", "/api/practice/focus-sets", { tags: ["geometry"], count: 10, low: 800, high: 900 })).status, 409);
    });

    await t.test("default sheets: the library lists all eight, a copy keeps its look, and only the owner can restyle", async () => {
      const { b } = await person(); const other = await person();
      const lib = (await b.request("GET", "/api/sheets/templates")).data;
      assert.deepEqual(lib.map((x: { id: string; count: number }) => [x.id, x.count]), [["blind-75", 75], ["neetcode-150", 150], ["atcoder-bootcamp", 300], ["striver-a2z", 414], ["striver-sde", 117], ["atcoder-typical90", 90], ["pck-prelims", 252], ["pck-finals", 314]]);
      const added = await b.request("POST", "/api/sheets/templates/blind-75");
      assert.equal(added.status, 201); assert.equal(added.data.added, 75);
      const mine = (await b.request("GET", "/api/sheets")).data.find((s: { id: number }) => s.id === added.data.id);
      assert.deepEqual([mine.title, mine.color, mine.wallpaper, mine.sticker, mine.total], ["Blind 75", "pink", "dots", "fire", 75]);
      assert.equal((await b.request("POST", "/api/sheets/templates/nope")).status, 404);
      assert.equal((await b.request("PATCH", `/api/sheets/${added.data.id}/style`, { color: "sky", wallpaper: "waves", sticker: "rocket" })).status, 200);
      assert.equal((await b.request("PATCH", `/api/sheets/${added.data.id}/style`, { color: "#fff", wallpaper: "waves", sticker: "rocket" })).status, 400);
      assert.equal((await other.b.request("PATCH", `/api/sheets/${added.data.id}/style`, { color: "sky", wallpaper: "waves", sticker: "rocket" })).status, 404);
    });

    await t.test("club world: members only; chat; opt-in leaderboard; Blitz between opted-in members; contest standings", async () => {
      const owner = await person("faculty"), asha = await person(), ben = await person(), outsider = await person();
      const club = (await owner.b.request("POST", "/api/clubs", { name: "World Club" })).data;
      const invite = (await owner.b.request("POST", `/api/clubs/${club.id}/invites`, {})).data;
      for (const m of [asha, ben]) assert.equal((await m.b.request("POST", "/api/clubs/join", { code: invite.code })).status, 200);
      const w = `/api/clubs/${club.id}/world`;
      assert.equal((await outsider.b.request("GET", `${w}/messages`)).status, 404, "no existence leak to outsiders");

      assert.equal((await asha.b.request("POST", `${w}/messages`, { body: "  " })).status, 400);
      assert.equal((await asha.b.request("POST", `${w}/messages`, { body: "Who's up for a race?" })).status, 201);
      const msgs = (await ben.b.request("GET", `${w}/messages`)).data;
      assert.deepEqual(msgs.map((m: { body: string; mine: boolean }) => [m.body, m.mine]), [["Who's up for a race?", false]]);
      assert.equal((await ben.b.request("GET", `${w}/messages?after=${msgs[0].id}`)).data.length, 0);

      const board0 = (await ben.b.request("GET", `${w}/leaderboard`)).data;
      assert.deepEqual([board0.rows.length, board0.hidden, board0.me.on], [0, 3, false], "nobody is shown until they opt in");
      assert.equal((await asha.b.request("POST", `${w}/blitz`, { opponentId: ben.id, rating: 1200, minutes: 30 })).status, 404, "Ben hasn't opted in");
      for (const m of [asha, ben]) await m.b.request("PUT", `${w}/leaderboard/me`, { on: true });
      const ashaP = await profile(asha.id, "Asha_CF", 1200), benP = await profile(ben.id, "Ben_CF", 1250);
      await submit(ashaP, "c:900:A", "OK", "now()-interval '1 day'");
      const board = (await owner.b.request("GET", `${w}/leaderboard`)).data;
      assert.deepEqual(board.rows.map((r: { name: string }) => r.name).length, 2);
      assert.equal(board.rows[0].userId, asha.id, "Asha practised, so she leads");
      assert.deepEqual((await asha.b.request("GET", `${w}/players`)).data.map((p: { userId: number }) => p.userId), [ben.id]);

      const race = await asha.b.request("POST", `${w}/blitz`, { opponentId: ben.id, rating: 1200, minutes: 30 });
      assert.equal(race.status, 201);
      assert.equal((await asha.b.request("POST", `${w}/blitz`, { opponentId: ben.id, rating: 1200, minutes: 30 })).status, 409, "one open race per pair");
      const pending = (await ben.b.request("GET", `${w}/blitz`)).data[0];
      assert.deepEqual([pending.status, pending.problemKey], ["pending", null], "the problem stays hidden until the start");
      assert.equal((await asha.b.request("POST", `${w}/blitz/${race.data.id}/answer`, { accept: true })).status, 403, "the challenger can't accept for the opponent");
      assert.equal((await ben.b.request("POST", `${w}/blitz/${race.data.id}/answer`, { accept: true })).status, 200);
      const active = (await ben.b.request("GET", `${w}/blitz`)).data[0];
      assert.deepEqual([active.status, active.problemKey], ["active", "c:901:A"], "the only 1200 problem neither has touched");
      await submit(benP, "c:901:A", "OK", "now()");
      const result = (await asha.b.request("POST", `${w}/blitz/${race.data.id}/check`)).data;
      assert.deepEqual([result.status, result.winnerId, result.syncFailed], ["finished", ben.id, true], "the stored verdict decides even when Codeforces is unreachable");

      assert.equal((await asha.b.request("POST", `${w}/contests`, { title: "R1", startsAt: new Date().toISOString(), durationMinutes: 60, problems: ["900A"] })).status, 403);
      assert.equal((await owner.b.request("POST", `${w}/contests`, { title: "R1", startsAt: new Date().toISOString(), durationMinutes: 60, problems: ["999Z"] })).status, 400);
      const future = await owner.b.request("POST", `${w}/contests`, { title: "Later", startsAt: new Date(Date.now() + 86_400_000).toISOString(), durationMinutes: 60, problems: ["900B"] });
      const hidden = (await asha.b.request("GET", `${w}/contests/${future.data.id}`)).data;
      assert.deepEqual([hidden.started, hidden.problems[0].key, hidden.standings.length], [false, "", 0], "problems are hidden before the start");
      const live = await owner.b.request("POST", `${w}/contests`, { title: "Now", startsAt: new Date(Date.now() - 30 * 60_000).toISOString(), durationMinutes: 120,
        problems: ["https://codeforces.com/problemset/problem/900/C", "900B"] });
      assert.equal(live.status, 201);
      await submit(ashaP, "c:900:C", "WRONG_ANSWER", "now()-interval '20 minutes'"); await submit(ashaP, "c:900:C", "OK", "now()-interval '10 minutes'");
      const standing = (await ben.b.request("GET", `${w}/contests/${live.data.id}`)).data;
      assert.deepEqual(standing.problems.map((p: { letter: string; key: string }) => `${p.letter}:${p.key}`), ["A:c:900:C", "B:c:900:B"]);
      assert.equal(standing.standings[0].userId, asha.id); assert.equal(standing.standings[0].solved, 1);
      assert.equal(standing.standings[0].cells[0].wrongBefore, 1);
      assert.equal((await outsider.b.request("GET", `${w}/contests/${live.data.id}`)).status, 404);
    });
  } finally { await api.close(); await fixture.close(); }
});
