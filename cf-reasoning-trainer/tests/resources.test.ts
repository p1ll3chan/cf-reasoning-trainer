// C6 mentor resource recommendations: staff-only, catalog-only, anonymous AI input, spend cap and cache.
// The AI step is a fake here: no network, no cost.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { RESOURCES, RESOURCE_BY_ID, levelOf, practiceUrl } from "../shared/resources";
import { candidates, focusTopics, parseAiAnswer } from "../server/resources/service";
import type { OpenRouterChat } from "../server/resources/openrouter";

test("catalog: unique ids, https links, known levels; practice links use Codeforces' filter format", () => {
  assert.equal(RESOURCE_BY_ID.size, RESOURCES.length);
  for (const r of RESOURCES) { assert.match(r.url, /^https:\/\//); assert.ok(r.levels.length && r.topics.length && r.note.length <= 200, r.id); }
  assert.equal(practiceUrl("dp", 1200, 1400), "https://codeforces.com/problemset?tags=dp,1200-1400");
  assert.deepEqual([levelOf(null), levelOf(1199), levelOf(1200), levelOf(1900)], ["beginner", "beginner", "intermediate", "advanced"]);
});

test("focus topics: weakest solve rate first, then untouched core topics; candidates match level and topic", () => {
  const f = focusTopics([{ tag: "dp", tried: 6, solved: 1 }, { tag: "greedy", tried: 5, solved: 4 }, { tag: "graphs", tried: 4, solved: 2 }, { tag: "math", tried: 2, solved: 0 }], "intermediate");
  assert.deepEqual(f.map(x => [x.tag, x.reason]), [["dp", "low solve rate"], ["graphs", "low solve rate"], ["binary search", "not practised yet"]]);
  const c = candidates(f, "intermediate");
  assert.ok(c.length > 0 && c.length <= 6);
  for (const r of c) { assert.ok(r.levels.includes("intermediate"), r.id); assert.ok(f.some(x => r.topics.includes(x.tag)), r.id); }
  assert.deepEqual(candidates([], "beginner"), []);
});

test("AI answers: code fences stripped, long text shortened not discarded, junk rejected", () => {
  const long = "word ".repeat(120);
  const a = parseAiAnswer("```json\n" + JSON.stringify({ summary: long, picks: [{ id: " cpa-dfs ", reason: long }] }) + "\n```")!;
  assert.ok(a.summary.length <= 300 && a.summary.endsWith("…")); assert.ok(a.picks[0].reason.length <= 300); assert.equal(a.picks[0].id, "cpa-dfs");
  assert.equal(parseAiAnswer("not json"), null);
  assert.equal(parseAiAnswer(JSON.stringify({ summary: "s", picks: [] })), null);
});

test("club resources API", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database;
  const calls: Array<Parameters<OpenRouterChat>[0]> = [];
  let reply: Awaited<ReturnType<OpenRouterChat>> = { ok: true, content: "", costUsd: 0.0004, promptTokens: 900, completionTokens: 200 };
  const chat: OpenRouterChat = async req => { calls.push(req); return reply; };
  const off = await testApi(db.config, db.database);
  const on = await testApi({ ...db.config, AI_COACH_ENABLED: "true", OPENROUTER_API_KEY: "sk-or-test", AI_COACH_INPUT_USD_PER_M: 0.1,
    AI_COACH_OUTPUT_USD_PER_M: 0.5, AI_COACH_SPEND_LIMIT_USD: 1, AI_COACH_DAILY_CALLS_PER_CLUB: 40 }, db.database, undefined, undefined, chat);
  const person = async (base: string, type: "student" | "faculty" = "student") => { const b = new Browser(base, db.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number, username: response.data.user.username as string }; };
  try {
    const owner = await person(on.base, "faculty"), s1 = await person(on.base), s2 = await person(on.base), outsider = await person(on.base);
    const club = (await owner.b.request("POST", "/api/clubs", { name: "Resource Club" })).data;
    for (const s of [s1, s2]) {
      const invite = (await owner.b.request("POST", `/api/clubs/${club.id}/invites`, {})).data;
      assert.equal((await s.b.request("POST", "/api/clubs/join", { code: invite.code })).status, 200);
    }
    await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags) values
      ('c:1:A',1,'A','p1','PROGRAMMING',1300,true,null,'{dp}'),('c:2:A',2,'A','p2','PROGRAMMING',1300,true,null,'{dp}'),
      ('c:3:A',3,'A','p3','PROGRAMMING',1300,true,null,'{dp,graphs}'),('c:4:A',4,'A','p4','PROGRAMMING',1300,true,null,'{greedy}')`);
    await pool.query("insert into cf_contests(id,name,type,phase,start_at,duration_seconds) values(9001,'Codeforces Round (Div. 2)','CF','BEFORE',now()+interval '3 days',7200),(9002,'Codeforces Round (Div. 1)','CF','BEFORE',now()+interval '4 days',7200)");
    const prof = async (userId: number, handle: string, rating: number) =>
      (await pool.query("insert into user_cf_profiles(user_id,handle,handle_lower,active,rating) values($1,$2,lower($2::varchar),true,$3) returning id", [userId, handle, rating])).rows[0].id as number;
    const p1 = await prof(s1.id, "secret_handle_one", 1350); await prof(s2.id, "secret_handle_two", 1500);
    let sid = 1;
    const sub = (profileId: number, key: string, verdict: string) => pool.query(`insert into user_cf_submissions(profile_id,submission_id,problem_key,contest_id,problem_index,problem_name,problem_type,created_at,participant_type,verdict,language,testset,passed_test_count,time_consumed_millis,memory_consumed_bytes)
      values($1,$2,$3,1,'A','x','PROGRAMMING',now()-interval '2 days','PRACTICE',$4,'C++','TESTS',1,1,1)`, [profileId, sid++, key, verdict]);
    for (const k of ["c:1:A", "c:2:A", "c:3:A"]) await sub(p1, k, "WRONG_ANSWER");
    await sub(p1, "c:4:A", "OK");
    const url = `/api/clubs/${club.id}/resources`;

    await t.test("staff only; former students drop out", async () => {
      assert.equal((await s1.b.request("GET", url)).status, 403);
      assert.equal((await outsider.b.request("GET", url)).status, 404);
      assert.equal((await owner.b.request("GET", `${url}?student=${outsider.id}`)).status, 404);
      assert.equal((await s1.b.request("POST", `${url}/rank`, { student: null })).status, 403);
    });

    await t.test("rule picks from the student's Codeforces results, free and without AI", async () => {
      const r = await owner.b.request("GET", `${url}?student=${s1.id}`);
      assert.equal(r.status, 200);
      assert.equal(r.data.level, "intermediate"); assert.equal(r.data.window, 1400);
      assert.deepEqual(r.data.focus[0], { tag: "dp", tried: 3, solved: 0, reason: "low solve rate" });
      assert.ok(r.data.picks.length > 0);
      for (const p of r.data.picks) assert.ok(RESOURCE_BY_ID.has(p.id) && r.data.resources[p.id].url === RESOURCE_BY_ID.get(p.id)!.url);
      assert.equal(r.data.practice[0].url, "https://codeforces.com/problemset?tags=dp,1400-1600");
      assert.deepEqual(r.data.contests.map((c: { id: number }) => c.id), [9001], "Div. 1 is filtered out for an intermediate");
      assert.equal(r.data.ai, null); assert.equal(r.data.aiAvailable, true);
      assert.equal(calls.length, 0, "GET never calls the AI");
    });

    await t.test("AI off: the rank route refuses and spends nothing", async () => {
      const ownerOff = new Browser(off.base, db.config.APP_ORIGIN); ownerOff.cookie = owner.b.cookie; ownerOff.csrf = owner.b.csrf;
      const r = await ownerOff.request("POST", `${url}/rank`, { student: s1.id });
      assert.equal(r.status, 503);
      assert.equal((await pool.query("select count(*)::int n from ai_spend")).rows[0].n, 0);
    });

    await t.test("AI ranking: anonymous input, invented ids dropped, cost settled, then cached", async () => {
      const valid = (await owner.b.request("GET", `${url}?student=${s1.id}`)).data.picks[0].id;
      reply = { ok: true, costUsd: 0.0004, promptTokens: 900, completionTokens: 200,
        content: JSON.stringify({ summary: "Focus on DP basics.", picks: [{ id: "made-up-book", reason: "x" }, { id: valid, reason: "Three DP misses: start here." }, { id: valid, reason: "dup" }] }) };
      const r = await owner.b.request("POST", `${url}/rank`, { student: s1.id });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      assert.deepEqual(r.data.ai.picks, [{ id: valid, reason: "Three DP misses: start here." }]);
      assert.equal(r.data.ai.cached, false); assert.equal(r.data.ai.model, "anthropic/claude-haiku-5.5");
      assert.equal(calls.length, 1);
      const sent = JSON.stringify(calls[0]);
      for (const secret of ["secret_handle_one", s1.username, "Resource Club"]) assert.ok(!sent.includes(secret), `AI input leaks ${secret}`);
      const { rows: [spend] } = await pool.query("select status, cost_usd, reserved_usd from ai_spend");
      assert.equal(spend.status, "settled"); assert.equal(spend.cost_usd, 0.0004); assert.ok(spend.reserved_usd > 0);
      const again = await owner.b.request("POST", `${url}/rank`, { student: s1.id });
      assert.equal(again.data.ai.cached, true); assert.equal(calls.length, 1, "same inputs: no second paid call");
      assert.equal((await owner.b.request("GET", `${url}?student=${s1.id}`)).data.ai.summary, "Focus on DP basics.");
    });

    await t.test("an answer citing nothing from the catalog is discarded; failures are recorded honestly", async () => {
      reply = { ok: true, costUsd: 0.0003, promptTokens: 800, completionTokens: 100, content: JSON.stringify({ summary: "s", picks: [{ id: "invented", reason: "x" }] }) };
      assert.equal((await owner.b.request("POST", `${url}/rank`, { student: null })).status, 502);
      reply = { ok: false, sent: false, reason: "OpenRouter answered 402" };
      assert.equal((await owner.b.request("POST", `${url}/rank`, { student: s2.id })).status, 502);
      const { rows } = await pool.query("select status from ai_spend order by id");
      assert.deepEqual(rows.map(r => r.status), ["settled", "settled", "failed"]);
    });

    await t.test("spend cap: a call whose worst case would pass the cap is refused before sending", async () => {
      await pool.query("insert into ai_spend(feature,model,club_id,reserved_usd,status) values('resources','m',$1,0.9999,'unknown')", [club.id]);
      const before = calls.length;
      const r = await owner.b.request("POST", `${url}/rank`, { student: s2.id });
      assert.equal(r.status, 503); assert.match(r.data.message, /budget/);
      assert.equal(calls.length, before);
    });

    await t.test("a student who leaves can't be looked up", async () => {
      assert.equal((await s1.b.request("POST", `/api/clubs/${club.id}/leave`)).status, 200);
      assert.equal((await owner.b.request("GET", `${url}?student=${s1.id}`)).status, 404);
    });
  } finally { await on.close(); await off.close(); await db.close(); }
});
