// The student Home page: contests to join, unfinished problems, the week, club news and wins.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { postToRead } from "../shared/blogs";
import { countdown, pickContests, type HomeContest, type HomeFeed } from "../shared/home";

test("contest countdown, and a Codeforces round is always among the next contests", () => {
  const now = Date.parse("2026-12-25T10:00:00Z"), after = (minutes: number) => new Date(now + minutes * 60_000).toISOString();
  assert.deepEqual([-1, 0, 35, 60, 135, 1440, 2 * 1440 + 245].map(m => countdown(after(m), now)), ["live now", "live now", "in 35 min", "in 1 h", "in 2 h 15 min", "in 1 d", "in 2 d 4 h"]);
  const list = (...kinds: HomeContest["kind"][]) => pickContests(kinds.map((kind, n) => ({ kind, n }))).map(c => c.n);
  assert.deepEqual(list("atcoder", "leetcode", "codechef", "leetcode", "codeforces", "codeforces"), [0, 1, 2, 4]);
  assert.deepEqual(list("atcoder", "codeforces", "codechef", "codeforces"), [0, 1, 2]);
  assert.deepEqual(list("leetcode"), [0]);
});

test("the post on Home comes from an algorithms blog unless its newest is old", () => {
  const now = Date.parse("2026-12-25T00:00:00Z"), post = (source: string, days: number) => ({ source, title: source, url: "https://example.com", publishedAt: new Date(now - days * 86_400_000).toISOString(), image: null });
  assert.equal(postToRead([post("bytebytego", 1), post("petr", 9), post("smax", 20)], now)?.source, "petr");
  assert.equal(postToRead([post("bytebytego", 1), post("smax", 200)], now)?.source, "bytebytego");
  assert.equal(postToRead([], now), undefined);
});

test("home feed: only the caller's own practice and their own clubs' news", { timeout: 180_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database; const api = await testApi(db.config, db.database);
  const person = async (type: "student" | "faculty" = "student") => { const b = new Browser(api.base, db.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number }; };
  const home = async (p: { b: Browser }) => (await p.b.request("GET", "/api/home?tz=UTC")).data as HomeFeed;
  try {
    const owner = await person("faculty"), asha = await person(), ben = await person();
    assert.equal((await new Browser(api.base, db.config.APP_ORIGIN).request("GET", "/api/home")).status, 401);
    const empty = await home(asha);
    assert.deepEqual([empty.unfinished, empty.week, empty.news, empty.wins], [[], { solved: 0, days: 0, minutes: 0 }, [], []]);

    await pool.query(`insert into cf_contests(id,name,type,phase,duration_seconds,start_at) values
      (50,'Round 50 (Div. 2)','CF','FINISHED',7200,now()-interval '3 days'),(51,'Round 50 (Div. 1)','CF','FINISHED',7200,now()-interval '3 days'),(60,'Round 60','CF','CODING',7200,now()-interval '1 hour')`);
    const problem = (key: string, name: string, rating: number | null) => { const [, contest, index] = key.split(":");
      return pool.query("insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags) values($1,$2,$3,$4,'PROGRAMMING',$5,true,'https://codeforces.com','{dp}')", [key, Number(contest), index, name, rating]); };
    for (const [key, name, rating] of [["c:50:A", "Solved later", 900], ["c:50:B", "Left over", 1200], ["c:50:C", "Far too hard", 2400], ["c:50:D", "Shared with Div. 1", 1300], ["c:51:A", "Shared with Div. 1", 1300],
      ["c:50:E", "Practice only", 1100], ["c:60:A", "Still running", 1000], ["c:50:F", "Only compile errors", 1000]] as const) await problem(key, name, rating);
    let sid = 1;
    const profile = async (user: number, handle: string) => Number((await pool.query("insert into user_cf_profiles(user_id,handle,handle_lower,active,rating) values($1,$2,$3,true,1000) returning id", [user, handle, handle.toLowerCase()])).rows[0].id);
    const submit = async (p: number, key: string, verdict: string, hoursAgo: number, type = "CONTESTANT") => { const { rows: [q] } = await pool.query("select * from cf_problems where key=$1", [key]);
      await pool.query(`insert into user_cf_submissions(profile_id,submission_id,problem_key,contest_id,problem_contest_id,problem_index,problem_name,problem_rating,problem_type,created_at,participant_type,verdict,language,testset,passed_test_count,time_consumed_millis,memory_consumed_bytes)
        values($1,$2,$3,$4,$4,$5,$6,$7,'PROGRAMMING',now()-make_interval(hours => $8),$9,$10,'C++17','TESTS',1,15,1024)`, [p, sid++, key, q.contest_id, q.problem_index, q.name, q.rating, hoursAgo, type, verdict]); };
    const a = await profile(asha.id, "Asha_CF"), b = await profile(ben.id, "Ben_CF");

    await t.test("problems to finish: tried in a finished contest, unsolved anywhere, within reach", async () => {
      await submit(a, "c:50:A", "WRONG_ANSWER", 72); await submit(a, "c:50:A", "OK", 2, "PRACTICE");
      await submit(a, "c:50:B", "WRONG_ANSWER", 72); await submit(a, "c:50:B", "TIME_LIMIT_EXCEEDED", 71);
      await submit(a, "c:50:C", "WRONG_ANSWER", 71);
      await submit(a, "c:50:D", "WRONG_ANSWER", 71); await submit(a, "c:51:A", "OK", 24, "PRACTICE");
      await submit(a, "c:50:E", "WRONG_ANSWER", 24, "PRACTICE"); await submit(a, "c:60:A", "WRONG_ANSWER", 0); await submit(a, "c:50:F", "COMPILATION_ERROR", 71);
      const mine = (await home(asha)).unfinished;
      assert.deepEqual(mine.map(p => [p.problemKey, p.tries, p.contest]), [["c:50:B", 2, "Round 50 (Div. 2)"]]);
      assert.deepEqual((await home(ben)).unfinished, []);
    });

    await t.test("week: first solves and practice days, against the seven days before", async () => {
      await submit(b, "c:50:A", "OK", 24 * 9); await submit(b, "c:50:A", "OK", 1); await submit(b, "c:50:B", "OK", 24 * 9);
      const { week, previousWeek } = await home(ben);
      assert.deepEqual([week, previousWeek], [{ solved: 0, days: 0, minutes: 0 }, { solved: 2, days: 1, minutes: 0 }], "solving it again doesn't count");
      assert.equal((await home(asha)).week.solved, 2);
    });

    await t.test("wins: a first rated contest isn't a record; a better one is; finished sheets count", async () => {
      const rated = (contest: number, days: number, rating: number) => pool.query("insert into user_cf_rating_changes(profile_id,contest_id,contest_name,rank,old_rating,new_rating,rating_update_at) values($1,$2,$3,1,0,$4,now()-make_interval(days => $5))", [a, contest, `Round ${contest}`, rating, days]);
      await rated(48, 9, 950);
      assert.deepEqual((await home(asha)).wins.map(w => w.kind), ["hardest"]);
      await rated(49, 6, 1010); await rated(50, 3, 990);
      const sheet = (await asha.b.request("POST", "/api/sheets", { title: "Two problems", sourceName: "x.csv", clubIds: [], rows: [{ row: 1, link: "https://codeforces.com/problemset/problem/50/A" }, { row: 2, link: "https://example.com/p" }] })).data;
      assert.deepEqual((await home(asha)).wins.map(w => w.kind), ["rating", "hardest"], "the sheet has one item left");
      const items = (await asha.b.request("GET", `/api/sheets/${sheet.id}`)).data.items as Array<{ id: number; done: boolean }>;
      await pool.query("insert into sheet_item_checks(item_id,user_id) values($1,$2)", [items.find(i => !i.done)!.id, asha.id]);
      const wins = (await home(asha)).wins;
      assert.deepEqual(wins.map(w => w.kind === "rating" ? w.rating : w.kind === "hardest" ? w.problemKey : w.title), [1010, "c:51:A", "Two problems"]);
    });

    await t.test("club news and club contests reach members of that club only, and not the person who added them", async () => {
      const make = async (name: string, member: typeof asha) => { const id = (await owner.b.request("POST", "/api/clubs", { name })).data.id as number;
        const { code } = (await owner.b.request("POST", `/api/clubs/${id}/invites`, {})).data; assert.equal((await member.b.request("POST", "/api/clubs/join", { code })).status, 200); return id; };
      const one = await make("Club One", asha), two = await make("Club Two", ben);
      const add = (club: number, by: number, title: string) => pool.query("insert into club_links(club_id,created_by,title,url,topic) values($1,$2,$3,$4,'dp')", [club, by, title, `https://example.com/${encodeURIComponent(title)}`]);
      await add(one, owner.id, "Notes for One"); await add(one, asha.id, "Asha's own link"); await add(two, owner.id, "Notes for Two");
      await pool.query("insert into club_contests(club_id,created_by,title,starts_at,duration_minutes,problem_keys) values($1,$2,'Friday race',now()+interval '1 day',60,'[\"c:50:B\"]')", [one, owner.id]);
      await pool.query("insert into club_assignments(club_id,mentor_id,student_id,problem_key) values($1,$2,$3,'c:50:B')", [one, owner.id, asha.id]);
      const mine = await home(asha), theirs = await home(ben);
      assert.deepEqual(mine.news.map(n => `${n.kind} ${n.title}`).sort(), ["assignment Left over", "contest Friday race", "link Notes for One"]);
      assert.deepEqual(theirs.news.map(n => n.title), ["Notes for Two"]);
      assert.deepEqual([mine.contests.map(c => [c.kind, c.title, c.clubId]), theirs.contests], [[["club-contest", "Friday race", one]], []]);
    });

    await t.test("online contests: running and upcoming ones, never past or week-long ones", async () => {
      await pool.query(`insert into contest_events(source,external_id,name,url,starts_at,ends_at) values
        ('atcoder','abc1','ABC 1','https://atcoder.jp/contests/abc1',now()+interval '2 hours',now()+interval '4 hours'),('leetcode','w1','Weekly 1','https://leetcode.com/contest/w1/',now()-interval '30 minutes',now()+interval '1 hour'),
        ('codechef','LONG','Long one','https://www.codechef.com/LONG',now()-interval '3 days',now()+interval '3 days'),('codechef','OLD','Old','https://www.codechef.com/OLD',now()-interval '3 hours',now()-interval '1 hour'),
        ('codechef','S1','Starters 1','https://www.codechef.com/S1',now()+interval '3 hours',now()+interval '5 hours'),('codeforces','99','Round 99','https://codeforces.com/contests/99',now()+interval '9 days',now()+interval '10 days')`);
      assert.deepEqual((await home(ben)).contests.map(c => c.title), ["Weekly 1", "ABC 1", "Starters 1", "Round 99"]);
    });
  } finally { await api.close(); await db.close(); }
});
