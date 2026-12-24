// A problem that isn't in the saved list: fetch the latest list once, then look again.
import assert from "node:assert/strict";
import { test } from "node:test";
import { CodeforcesError, type CodeforcesClient } from "../server/codeforces/client";
import { createCatalogService, MISSING_COOLDOWN_MS } from "../server/codeforces/catalog";
import { Browser, testApi, testDatabase } from "./helpers";

test("a missing problem fetches the latest Codeforces list, at most once per cooldown", async t => {
  const { config, database, close } = await testDatabase();
  const listed = ["A"]; let calls = 0, down = false;
  const cf = {
    async problemset() { calls++; if (down) throw new CodeforcesError("unavailable", 503);
      return { problems: listed.map(index => ({ contestId: 2300, index, name: `Problem ${index}`, type: "PROGRAMMING", tags: [], rating: 1000 })), problemStatistics: [] }; },
    async contests() { return []; }, async user() { return []; }, async ratings() { return []; }, async submissions() { return []; },
  } as unknown as CodeforcesClient;
  const api = await testApi(config, database, cf);
  try {
    const owner = new Browser(api.base, config.APP_ORIGIN); await owner.register("faculty");
    const club = (await owner.request("POST", "/api/clubs", { name: "Fresh Club" })).data.id;
    const create = (problems: string[]) => owner.request("POST", `/api/clubs/${club}/world/contests`, { title: "R1", startsAt: new Date().toISOString(), durationMinutes: 60, problems });
    const lookup = (q: string) => owner.request("GET", `/api/clubs/${club}/problems/lookup?q=${q}`);

    const [made, found] = await Promise.all([create(["https://codeforces.com/problemset/problem/2300/A"]), lookup("2300A")]);
    assert.deepEqual([made.status, found.status, found.data.name], [201, 200, "Problem A"]);
    assert.equal(calls, 1, "requests at the same moment share one fetch");

    listed.push("B");
    const typo = await create(["2300A", "2300B", "9999Z"]);
    assert.equal(typo.status, 400); assert.match(typo.data.message, /^Codeforces doesn't list 2300B, 9999Z\./, "every missing problem is named");
    assert.equal((await lookup("9999Z")).status, 404); assert.equal(calls, 1, "typos don't fetch again during the cooldown");
    assert.equal((await owner.request("GET", `/api/clubs/${club}/world/contests`)).data.contests.length, 1, "nothing is half created");

    // Past the cooldown, a new problem is picked up; a failure says so and also waits before the next try.
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const catalog = createCatalogService(database.db, database.pool, cf);
    assert.equal(await catalog.fetchLatest(), true); assert.equal(calls, 1, "a list fetched minutes ago is current");
    t.mock.timers.tick(MISSING_COOLDOWN_MS + 1);
    assert.equal(await catalog.fetchLatest(), true); assert.equal(calls, 2); assert.equal((await lookup("2300B")).status, 200);
    t.mock.timers.tick(MISSING_COOLDOWN_MS + 1); down = true;
    assert.equal(await catalog.fetchLatest(), false); assert.equal(await catalog.fetchLatest(), false); assert.equal(calls, 3);
    const offline = await lookup("2300C"); assert.equal(offline.status, 404); assert.match(offline.data.message, /can't be reached right now/);
    assert.equal((await lookup("2300A")).status, 200, "the saved list survives a failed fetch");
  } finally { t.mock.timers.reset(); await api.close(); await close(); }
});
