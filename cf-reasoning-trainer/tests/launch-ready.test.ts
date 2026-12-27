// Launch load: fewer database trips per request without serving anyone stale access.
import { test } from "node:test";
import assert from "node:assert/strict";
import { testApi, testDatabase, Browser } from "./helpers";
import { ttlCache } from "../server/cache";

test("ttlCache shares one load, expires, forgets failures and ignores a load that was dropped", async () => {
  let now = 0, calls = 0; const cache = ttlCache(async (k: string) => `${k}${++calls}`, 10, 2, () => now);
  assert.deepEqual(await Promise.all([cache.get("a"), cache.get("a")]), ["a1", "a1"]);
  now = 11; assert.equal(await cache.get("a"), "a2");
  await cache.get("b"); await cache.get("c"); assert.equal(await cache.get("a"), "a5", "the oldest is dropped when full");
  let fail = true; const flaky = ttlCache(async () => { if (fail) throw new Error("down"); return "ok"; }, 1000);
  await assert.rejects(flaky.get(1)); fail = false; assert.equal(await flaky.get(1), "ok");
  const releases: Array<(v: string) => void> = []; const slow = ttlCache(() => new Promise<string>(r => releases.push(r)), 1000);
  const old = slow.get("x"); slow.drop("x"); const fresh = slow.get("x"); releases[1]("new"); releases[0]("old");
  assert.equal(await old, "old"); assert.equal(await fresh, "new"); assert.equal(await slow.get("x"), "new");
});

test("cached requests stay cheap and correct", { timeout: 120_000 }, async t => {
  const fixture = await testDatabase(), { pool } = fixture.database, api = await testApi(fixture.config, fixture.database);
  const person = async (type: "student" | "faculty") => { const b = new Browser(api.base, fixture.config.APP_ORIGIN); const { response } = await b.register(type as never); return { b, id: response.data.user.id as number }; };
  try {
    const owner = await person("faculty"), a = await person("student"), b = await person("student");
    const club = (await owner.b.request("POST", "/api/clubs", { name: "Launch" })).data.id;
    for (const s of [a, b]) await pool.query("insert into club_memberships(club_id,user_id,role,on_leaderboard) values($1,$2,'student',true)", [club, s.id]);
    const w = `/api/clubs/${club}/world`;
    const queries = async (job: () => Promise<unknown>) => { let n = 0; const query = pool.query.bind(pool); (pool as any).query = (...args: unknown[]) => { n++; return (query as any)(...args); }; try { await job(); } finally { (pool as any).query = query; } return n; };

    await t.test("an open chat costs one database query per check, and a new message shows at once", async () => {
      await a.b.request("GET", `${w}/messages`);
      assert.equal(await queries(() => a.b.request("GET", `${w}/messages`)), 1, "membership only");
      assert.equal((await b.b.request("POST", `${w}/messages`, { body: "hello" })).status, 201);
      const seen = (await a.b.request("GET", `${w}/messages`)).data; assert.equal(seen.at(-1).body, "hello"); assert.equal(seen.at(-1).mine, false);
      assert.equal((await b.b.request("GET", `${w}/messages`)).data.at(-1).mine, true, "ownership is per reader, not cached");
    });
    await t.test("the leaderboard costs the same however many members it lists", async () => {
      const cost = await queries(() => a.b.request("GET", `${w}/leaderboard`)); assert.ok(cost <= 4, `${cost} queries`);
      await b.b.request("PUT", `${w}/leaderboard/me`, { on: false });
      assert.equal((await a.b.request("GET", `${w}/leaderboard`)).data.rows.some((r: any) => r.userId === b.id), false, "leaving the board is immediate");
    });
    await t.test("a removed member loses access on the next request", async () => {
      assert.equal((await b.b.request("GET", `${w}/messages`)).status, 200);
      await pool.query("delete from club_memberships where club_id=$1 and user_id=$2", [club, b.id]);
      assert.equal((await b.b.request("GET", `${w}/messages`)).status, 404);
    });
    await t.test("signing out ends the session at once, even for a copied cookie", async () => {
      const cookie = a.b.cookie; assert.equal((await a.b.request("GET", "/api/user")).status, 200);
      assert.equal((await a.b.request("POST", "/api/logout")).status < 300, true);
      const copy = new Browser(api.base, fixture.config.APP_ORIGIN); copy.cookie = cookie;
      assert.equal((await copy.request("GET", "/api/user")).status, 401);
    });
  } finally { await api.close(); await fixture.close(); }
});
test("a quiet chat is checked less often", async () => {
  Object.assign(globalThis, { window: globalThis });
  const { chatPollMs } = await import("../client/src/components/club-world"), { contestPollMs } = await import("../client/src/components/club-world"), at = (min: number) => [{ createdAt: new Date(1e12 - min * 60_000).toISOString() }];
  assert.deepEqual([at(1), at(10), at(60), [], undefined].map(m => chatPollMs(m, 1e12)), [5000, 15_000, 30_000, 30_000, 30_000]);
  const start = (ms: number, started = false) => contestPollMs({ started, startsAt: new Date(1e12 + ms).toISOString() }, 1e12);
  assert.deepEqual([start(600_000), start(5000), start(-2000), start(-2000, true)], [30_000, 5300, 1000, 30_000]);
});
