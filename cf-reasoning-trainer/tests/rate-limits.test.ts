// Many students share one college address, so signed-in requests are limited per account. Every request here comes from 127.0.0.1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { Browser, testApi, testDatabase } from "./helpers";
import { ADDRESS_CEILING, boundedQueue } from "../server/middlewares/limits";

const password = randomBytes(24).toString("hex");
type Fixture = Awaited<ReturnType<typeof testDatabase>>;
/** Accounts are inserted directly: registration has its own per-address limit. */
async function accounts(fixture: Fixture, prefix: string, count: number, type = "student") {
  const hash = await bcrypt.hash(password, 12);
  await fixture.database.pool.query(`insert into users(username,name,email,password_hash,account_type)
    select $1||n,'Synthetic User',$1||n||'@example.invalid',$2,$4 from generate_series(1,$3::int) n`, [prefix, hash, count, type]);
  return Array.from({ length: count }, (_, i) => `${prefix}${i + 1}`);
}
async function signIn(base: string, origin: string, username: string, secret = password) {
  const b = new Browser(base, origin); await b.prepare();
  return { b, status: (await b.request("POST", "/api/login", { username, password: secret })).status };
}
/** Runs `job` for every item, `width` at a time. */
async function each<T, R>(items: T[], width: number, job: (item: T) => Promise<R>) {
  const out: R[] = []; let next = 0;
  await Promise.all(Array.from({ length: width }, async () => { while (next < items.length) { const i = next++; out[i] = await job(items[i]); } }));
  return out;
}
const count = (statuses: number[], status: number) => statuses.filter(s => s === status).length;

test("60 students on one address work normally; one abusive account and an anonymous flood are stopped", { timeout: 240_000 }, async t => {
  const fixture = await testDatabase(); const api = await testApi(fixture.config, fixture.database); const origin = fixture.config.APP_ORIGIN;
  try {
    const [teacher] = await accounts(fixture, "teacher_", 1, "faculty");
    const owner = (await signIn(api.base, origin, teacher)).b;
    const clubId = (await owner.request("POST", "/api/clubs", { name: "Shared address club" })).data.id as number;
    const { code } = (await owner.request("POST", `/api/clubs/${clubId}/invites`, {})).data;
    let students: Browser[] = [];

    await t.test("a class signs in and joins its club together", async () => {
      const signedIn = await each(await accounts(fixture, "student_", 60), 8, name => signIn(api.base, origin, name));
      assert.deepEqual([...new Set(signedIn.map(s => s.status))], [200]);
      students = signedIn.map(s => s.b);
      const joined = await each(students, 10, async b => [(await b.request("POST", "/api/clubs/join/preview", { code })).status, (await b.request("POST", "/api/clubs/join", { code })).status]);
      assert.deepEqual([...new Set(joined.flat())], [200]);
    });
    await t.test("a minute of club home polling and a chat message each are never refused", async () => {
      const chat = `/api/clubs/${clubId}/world/messages`;
      const statuses = await each(students.flatMap(b => Array.from({ length: 20 }, () => b)), 30, async b => (await b.request("GET", chat)).status);
      assert.equal(statuses.length, 1200); assert.deepEqual([...new Set(statuses)], [200]);
      const posts = await each(students, 10, async b => (await b.request("POST", chat, { body: "hello" })).status);
      assert.deepEqual([...new Set(posts)], [201]);
    });
    await t.test("one abusive account is stopped at its own allowance; the others are not affected", async () => {
      const [abuser, ...others] = students;
      const statuses = await each(Array(700).fill(abuser), 20, async b => (await b.request("GET", "/api/user")).status);
      assert.ok(count(statuses, 200) > 0 && count(statuses, 200) <= 600); assert.equal(count(statuses, 200) + count(statuses, 429), 700);
      assert.equal((await abuser.request("GET", "/api/clubs")).data.message, "Too many requests");
      const rest = await each(others, 10, async b => (await b.request("GET", "/api/user")).status);
      assert.deepEqual([...new Set(rest)], [200]);
    });
    await t.test("one student's chat limit is their own", async () => {
      const statuses = await each(Array(35).fill(students[1]), 5, async b => (await b.request("POST", `/api/clubs/${clubId}/world/messages`, { body: "spam" })).status);
      assert.equal(count(statuses, 429), 6, "30 a minute, one already used");
      assert.equal((await students[2].request("POST", `/api/clubs/${clubId}/world/messages`, { body: "hi" })).status, 201);
    });
    await t.test("an anonymous flood is stopped per address and creates no more sessions; signed-in students carry on", async () => {
      const sessions = async () => (await fixture.database.pool.query("select count(*)::int as n from sessions")).rows[0].n as number;
      const before = await sessions();
      const statuses = await each(Array(700).fill(0), 20, async () => (await fetch(`${api.base}/api/csrf`)).status);
      assert.ok(count(statuses, 429) >= 100);
      assert.equal(await sessions() - before, count(statuses, 200), "refused requests create no session");
      assert.equal((await fetch(`${api.base}/api/csrf`, { headers: { Cookie: "cf.sid=s%3Aforged.signature" } })).status, 429, "a forged cookie is anonymous");
      assert.equal((await fetch(`${api.base}/api/csrf`, { headers: { "X-Forwarded-For": "203.0.113.9" } })).status, 429, "a made-up address is ignored");
      assert.equal((await students[3].request("GET", "/api/user")).status, 200);
    });
  } finally { await api.close(); await fixture.close(); }
});

test("sign-in and registration keep their per-address limits, and the address ceiling covers signed-in requests", { timeout: 240_000 }, async t => {
  const fixture = await testDatabase(); const origin = fixture.config.APP_ORIGIN;
  const withApi = async (job: (base: string) => Promise<void>) => { const api = await testApi(fixture.config, fixture.database); try { await job(api.base); } finally { await api.close(); } };
  try {
    const names = await accounts(fixture, "member_", 25);
    await t.test("20 failed sign-ins are allowed; successes in between don't reset the count", () => withApi(async base => {
      for (let i = 0; i < 19; i++) assert.equal((await signIn(base, origin, names[i], "wrong-password")).status, 401);
      for (const name of names.slice(0, 3)) assert.equal((await signIn(base, origin, name)).status, 200);
      assert.equal((await signIn(base, origin, names[20], "wrong-password")).status, 401);
      assert.equal((await signIn(base, origin, names[21], "wrong-password")).status, 429);
      assert.equal((await signIn(base, origin, names[22])).status, 429, "the right password doesn't get past it either");
    }));
    await t.test("guesses sent in parallel can't pass the limit", () => withApi(async base => {
      const statuses = await Promise.all(Array.from({ length: 40 }, async (_, i) => (await signIn(base, origin, names[i % 25], "wrong-password")).status));
      assert.deepEqual([count(statuses, 401), count(statuses, 429)], [20, 20]);
    }));
    await t.test("a class can register together from one address; past 200 is refused, without using up sign-ins", () => withApi(async base => {
      assert.equal((await new Browser(base, origin).register()).response.status, 201);
      const visitor = new Browser(base, origin); await visitor.prepare();
      const statuses = await each(Array(200).fill(0), 20, async () => (await visitor.request("POST", "/api/register", {})).status); // refused input still counts
      assert.deepEqual([count(statuses, 400), count(statuses, 429)], [199, 1]);
      assert.equal((await signIn(base, origin, names[0])).status, 200);
    }));
    await t.test("one address can't go past the ceiling by adding up accounts", () => withApi(async base => {
      const { b } = await signIn(base, origin, names[0]);
      await each(Array(ADDRESS_CEILING).fill(0), 50, async () => { await (await fetch(`${base}/api/user`)).arrayBuffer(); });
      assert.equal((await b.request("GET", "/api/user")).status, 429);
    }));
  } finally { await fixture.close(); }
});

test("the bounded queue caps running jobs, refuses beyond its queue and recovers after failures", async () => {
  const run = boundedQueue(2, 3, "busy"); let running = 0, peak = 0;
  const job = (fail = false) => async () => { peak = Math.max(peak, ++running); await new Promise(resolve => setTimeout(resolve, 10)); running--; if (fail) throw new Error("failed"); return "done"; };
  const results = await Promise.allSettled([job(true), job(), job(), job(), job(), job()].map(j => run(j)));
  assert.equal(peak, 2);
  assert.deepEqual(results.map(r => r.status === "fulfilled" ? r.value : r.reason.message), ["failed", "done", "done", "done", "done", "busy"]);
  assert.equal(await run(job()), "done"); assert.equal(running, 0);
});
