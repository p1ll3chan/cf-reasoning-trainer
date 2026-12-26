// Try it with your handle, the likely rating range, set difficulty and who's online.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Browser, testApi, testDatabase } from "./helpers";
import { createTryoutService, TRYOUT_LIMITS } from "../server/tryout/service";
import { createPresence, ONLINE_MS } from "../server/clubs/presence";
import { requireMembership } from "../server/clubs/access";
import { createPracticeService } from "../server/practice/service";
import { CodeforcesError, type CodeforcesClient } from "../server/codeforces/client";
import { groupOf, rangeKeys, ratingRange, type RangeTable } from "../server/training/rating-range";
import type { TargetState } from "../server/training/target-model";
import { evaluateRange, fitRange, rangeRows, type Row } from "../script/rating-range";
import { setRange, type ClubOnline } from "../shared/practice";
import type { Tryout } from "../shared/tryout";

const DAY = 86_400, NOW = Date.parse("2026-12-26T00:00:00Z");
const change = (daysAgo: number, newRating: number, handle = "Some_Body") => ({ contestId: 1, contestName: "Round", handle, rank: 1, ratingUpdateTimeSeconds: NOW / 1000 - daysAgo * DAY, oldRating: 0, newRating });
const state = (over: Partial<TargetState> = {}): TargetState => ({ rating: 1250, contests: 10, recent90: 2, recent180: 4, sinceDays: 5, change90: 0, change180: 0, peak: 1300, ...over });

test("tryout: odds for the next targets, and plain answers when there is nothing to compare", async () => {
  const answers: Record<string, ReturnType<typeof change>[]> = { busy: [change(60, 1190), change(10, 1240)], idle: [change(400, 1500)], fresh: [] };
  const service = createTryoutService({ ratings: async h => { if (!answers[h]) throw new CodeforcesError("not_found", 404); return answers[h]; } }, () => NOW);
  const r = await service.read("busy"); assert.ok(r.status === "ok");
  assert.deepEqual([r.handle, r.rating, r.targets.map(t => t.target)], ["Some_Body", 1240, [1300, 1400, 1500, 1600]]);
  for (const [i, t] of r.targets.entries()) { assert.ok(t.chances[0] > 0 && t.chances[1] >= t.chances[0] && t.chances[1] < 1); if (i) assert.ok(t.chances[1] <= r.targets[i - 1].chances[1]); }
  assert.equal((await service.read("idle")).status, "inactive"); assert.equal((await service.read("fresh")).status, "unrated");
  await assert.rejects(service.read("nobody"), { status: 404 });
});

test("tryout: repeats don't ask Codeforces again, and visitors can't build a queue or pass the hourly share", async () => {
  let calls = 0, time = NOW, release = () => {};
  let wait: Promise<void> | null = null;
  const service = createTryoutService({ ratings: async () => { calls++; if (wait) await wait; return [change(1, 1000)]; } }, () => time);
  await service.read("One"); await service.read("one"); assert.equal(calls, 1, "capitals don't matter");
  time += TRYOUT_LIMITS.keepMs + 1; await service.read("one"); assert.equal(calls, 2, "an old answer is looked up again");
  wait = new Promise<void>(r => { release = r; });
  const waiting = [...Array(TRYOUT_LIMITS.waiting).keys()].map(i => service.read(`w${i}`)), same = service.read("W0");
  await assert.rejects(service.read("extra"), { status: 429 });
  release(); await Promise.all([...waiting, same]); wait = null; assert.equal(calls, 2 + TRYOUT_LIMITS.waiting, "two people asking for one handle share the call");
  for (let i = calls; i < TRYOUT_LIMITS.perHour; i++) await service.read(`n${i}`);
  await assert.rejects(service.read("late"), { status: 429 });
  time += 3_600_001; await service.read("late");
  const down = createTryoutService({ ratings: async () => { throw new CodeforcesError("unavailable", 503); } });
  await assert.rejects(down.read("abc"), { status: 503 }); await assert.rejects(down.read("abc"), { status: 503 }, "a failure isn't remembered as an answer");
});

test("set difficulty: three different levels that stay inside the training range", () => {
  assert.deepEqual((["easier", "stretch", "hard"] as const).map(l => setRange(1267, l)), [{ low: 1000, high: 1100 }, { low: 1200, high: 1300 }, { low: 1400, high: 1500 }]);
  assert.deepEqual(setRange(800, "easier"), { low: 800, high: 800 }); assert.deepEqual(setRange(400, "stretch"), { low: 800, high: 800 });
  for (const l of ["easier", "stretch", "hard"] as const) for (const s of [-200, 800, 3480, 3900]) { const r = setRange(s, l); assert.ok(r.low >= 800 && r.high <= 3500 && r.low <= r.high, `${s} ${l}`); }
});

test("rating range: thin groups fall back to wider ones, and the edges fall in the right group", () => {
  assert.deepEqual(rangeKeys(state()), ["2.2.1.1", "2.2.1", "2.2", "2", ""]);
  const table: RangeTable = { "": [-100, 300], "2": [-90, 200], "2.2.1": [-80, 150] };
  assert.deepEqual(ratingRange(table, state()), { low: 1170, high: 1400 }); assert.deepEqual(ratingRange(table, state({ contests: 1 })), { low: 1160, high: 1450 });
  assert.deepEqual([-51, -50, 50, 51].map(c => groupOf("trend", state({ change90: c }))), [0, 1, 1, 2]);
  const s = NOW / 1000, h = { id: "a", holdout: false, contestsBefore: 0, points: [{ at: s - DAY, rating: 1000 }, { at: s + 10 * DAY, rating: 1100 }, { at: s + 80 * DAY, rating: 1050 }, { at: s + 95 * DAY, rating: 1900 }] };
  assert.deepEqual(rangeRows([h], false, s, s + 90 * DAY).map(r => r.change), [50], "the last contest inside 90 days, nothing after");
  assert.equal(rangeRows([h], true, s, s + 90 * DAY).length, 0);
});

test("the range gate passes honest ranges and fails ones that are too narrow", () => {
  const rows: Row[] = Array.from({ length: 6000 }, (_, i) => { const strong = i % 2; return { user: i, state: state({ rating: strong ? 1650 : 1250 }), change: ((i * 7919) % 1001 - 500) * (strong ? 0.2 : 1) }; });
  const table = fitRange(rows, 100), good = evaluateRange(table, rows);
  assert.deepEqual(good.pass, { overall: true, groups: true, better: true });
  const narrow = Object.fromEntries(Object.entries(table).map(([k, [l, h]]) => [k, [l / 2, h / 2]])) as RangeTable;
  assert.equal(evaluateRange(narrow, rows).pass.overall, false); assert.equal(evaluateRange(narrow, rows).pass.groups, false);
});

test("routes: the public tryout, sets that mix ratings, the range switch and opt-in online status", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database;
  const now = Math.floor(Date.now() / 1000), asked: string[] = [];
  const api = await testApi(db.config, db.database, { ratings: async (h: string) => { asked.push(h); return [{ ...change(0, 1240, h), ratingUpdateTimeSeconds: now - DAY }]; } } as unknown as CodeforcesClient);
  const person = async (type: "student" | "faculty" = "student") => { const b = new Browser(api.base, db.config.APP_ORIGIN); const { response } = await b.register(type); return { b, id: response.data.user.id as number }; };
  try {
    await t.test("tryout works signed out, checks the handle, and saves nothing", async () => {
      const visitor = new Browser(api.base, db.config.APP_ORIGIN); visitor.csrf = (await visitor.request("GET", "/api/csrf")).data.csrfToken;
      const r = await visitor.request("POST", "/api/tryout", { handle: " Visitor_1 " }); assert.equal(r.status, 200); assert.equal((r.data as Tryout).status, "ok");
      assert.equal((await visitor.request("POST", "/api/tryout", { handle: "a b;c" })).status, 400); assert.deepEqual(asked, ["Visitor_1"]);
      const { rows: [n] } = await pool.query("select (select count(*) from user_cf_profiles)::int+(select count(*) from user_cf_rating_changes)::int as n"); assert.equal(n.n, 0);
      assert.ok(!JSON.stringify(api.logs).includes("Visitor_1"), "the handle isn't logged");
    });

    const asha = await person(), ben = await person(), owner = await person("faculty"), outsider = await person();
    await t.test("a set mixes the ratings in its range instead of taking only the easiest", async () => {
      await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags,solved_count)
        select 'c:'||(7000+i)||':A',7000+i,'A','P'||i,'PROGRAMMING',case when i<=20 then 1200 else 1300 end,true,'https://codeforces.com/problemset/problem/'||(7000+i)||'/A',array['dp'],i from generate_series(1,40) i`);
      const set = await asha.b.request("POST", "/api/practice/focus-sets", { tags: ["dp"], count: 10, low: 1200, high: 1300 }); assert.equal(set.status, 201);
      const { rows } = await pool.query<{ title: string }>("select title from sheet_items where sheet_id=$1 order by position", [set.data.id]);
      assert.deepEqual(rows.map(r => r.title), [20, 19, 18, 17, 16].map(i => `P${i} (1200)`).concat([40, 39, 38, 37, 36].map(i => `P${i} (1300)`)));
    });

    await t.test("the likely range is shown under 1900, stops at the switch, and can be turned off", async () => {
      const { rows: [p] } = await pool.query("insert into user_cf_profiles(user_id,handle,handle_lower,active,rating) values($1,'asha_cf','asha_cf',true,1250) returning id", [asha.id]);
      await pool.query("insert into user_cf_rating_changes(profile_id,contest_id,contest_name,rank,old_rating,new_rating,rating_update_at) values($1,1,'R',1,1200,1250,now()-interval '5 days')", [p.id]);
      const on = (await asha.b.request("GET", "/api/practice/analytics")).data.likely; assert.ok(on.low < 1250 && on.high > 1250 && on.days === 90);
      assert.equal((await createPracticeService(pool, { rangeShownBelow: 0 }).analytics(asha.id))!.likely, null);
      await pool.query("update user_cf_rating_changes set new_rating=1899 where profile_id=$1", [p.id]); assert.ok((await createPracticeService(pool).analytics(asha.id))!.likely);
      await pool.query("update user_cf_rating_changes set new_rating=1900 where profile_id=$1", [p.id]); assert.equal((await createPracticeService(pool).analytics(asha.id))!.likely, null);
      await pool.query("update user_cf_rating_changes set new_rating=1250 where profile_id=$1", [p.id]);
      assert.equal((await createPracticeService(pool, { rangeShownBelow: 1250 }).analytics(asha.id))!.likely, null);
    });

    await t.test("online: only members who turn it on are shown, only in that club, and only while active", async () => {
      const club = (await owner.b.request("POST", "/api/clubs", { name: "Online" })).data, invite = (await owner.b.request("POST", `/api/clubs/${club.id}/invites`, { role: "student" })).data;
      const second = (await owner.b.request("POST", "/api/clubs", { name: "Second" })).data, invite2 = (await owner.b.request("POST", `/api/clubs/${second.id}/invites`, { role: "student" })).data;
      for (const p of [asha, ben]) for (const i of [invite, invite2]) assert.equal((await p.b.request("POST", "/api/clubs/join", { code: i.code })).status, 200);
      const path = (id: number) => `/api/clubs/${id}/world/online`, see = async (p = ben, id = club.id) => (await p.b.request("GET", path(id))).data as ClubOnline;
      assert.deepEqual(await see(), { sharing: false, online: [] }, "hidden until turned on");
      assert.equal((await asha.b.request("PUT", `${path(club.id)}/me`, { on: true })).status, 200);
      assert.deepEqual((await see()).online.map(o => o.userId), [asha.id]); assert.deepEqual(await see(asha), { sharing: true, online: [] });
      assert.deepEqual((await see(ben, second.id)).online, [], "sharing in one club doesn't share in another");
      assert.equal((await outsider.b.request("GET", path(club.id))).status, 404); assert.equal((await outsider.b.request("PUT", `${path(club.id)}/me`, { on: true })).status, 404);
      assert.equal((await fetch(`${api.base}${path(club.id)}`)).status, 401);
      await asha.b.request("PUT", `${path(club.id)}/me`, { on: false }); assert.deepEqual((await see()).online, []);
      await asha.b.request("PUT", `${path(club.id)}/me`, { on: true }); await asha.b.request("POST", "/api/logout"); assert.deepEqual((await see()).online, [], "signing out hides at once");
      let time = 1e12; const presence = createPresence(pool, () => time), m = await requireMembership(pool, club.id, ben.id);
      presence.touch(asha.id); assert.equal((await presence.list(m)).online.length, 1); time += ONLINE_MS; assert.equal((await presence.list(m)).online.length, 0);
    });
  } finally { await api.close(); await db.close(); }
});
