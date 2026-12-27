// Local load check: how the API behaves when many signed-in students share one address and keep a club home open.
//   npx tsx script/load-students.ts [students] [app CPU cores] [database delay in ms] [--no-leaderboard]
// It always creates its own throwaway PostgreSQL cluster and server on 127.0.0.1 and takes no address, so it can't be
// pointed at a real site. The server runs in its own process (pinned to the given cores) and synthetic accounts only.
import { spawn, fork } from "node:child_process";
import { randomBytes } from "node:crypto";
import net from "node:net";
import { monitorEventLoopDelay } from "node:perf_hooks";
import bcrypt from "bcrypt";
import { createDatabase } from "../server/db";
import { Browser, freePort, testApi, testDatabase } from "../tests/helpers";

const withBoard = !process.argv.includes("--no-leaderboard");
const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
type Ready = { base: string; origin: string; clubId: number; password: string };
type Usage = { cpuMs: number; rssMb: number; loopP99Ms: number };

/** Delays each packet to the database, like a database on another machine. */
async function delayedPort(target: number, ms: number) {
  if (!ms) return target;
  const port = await freePort();
  net.createServer(client => {
    const server = net.connect(target, "127.0.0.1"); client.setNoDelay(true); server.setNoDelay(true);
    client.on("data", chunk => setTimeout(() => server.write(chunk), ms)); server.pipe(client);
    client.on("close", () => server.destroy()); server.on("close", () => client.destroy());
    client.on("error", () => {}); server.on("error", () => {});
  }).listen(port, "127.0.0.1").unref();
  return port;
}
async function serve(students: number, delay: number) {
  const fixture = await testDatabase(); const { pool } = fixture.database;
  const password = randomBytes(24).toString("hex");
  await pool.query(`insert into users(username,name,email,password_hash) select 'load_'||n,'Synthetic Student','load_'||n||'@example.invalid',$1 from generate_series(1,$2::int) n`, [await bcrypt.hash(password, 12), students]);
  const { rows: [club] } = await pool.query("insert into clubs(name) values('Load check') returning id");
  await pool.query("insert into club_memberships(club_id,user_id,role,on_leaderboard) select $1,id,'student',true from users", [club.id]);
  await pool.query("insert into club_messages(club_id,user_id,body) select $1,(select min(id) from users),'Synthetic message number '||n from generate_series(1,100) n", [club.id]);
  const url = new URL(fixture.config.DATABASE_URL); url.port = String(await delayedPort(Number(url.port), delay));
  const database = createDatabase({ DATABASE_URL: url.toString() });
  const api = await testApi(fixture.config, database);
  const loop = monitorEventLoopDelay({ resolution: 10 }); loop.enable();
  let cpu = process.cpuUsage();
  process.on("message", async message => {
    if (message === "usage") {
      const used = process.cpuUsage(cpu); cpu = process.cpuUsage();
      process.send!({ cpuMs: (used.user + used.system) / 1000, rssMb: process.memoryUsage.rss() / 2 ** 20, loopP99Ms: loop.percentile(99) / 1e6 } satisfies Usage);
      loop.reset();
    } else { await api.close(); await database.pool.end(); await fixture.close(); process.exit(0); }
  });
  process.send!({ base: api.base, origin: fixture.config.APP_ORIGIN, clubId: club.id, password } satisfies Ready);
}

async function main(students: number, cores: number, delay: number) {
  const child = fork(import.meta.filename, ["--serve", String(students), String(delay)], { execArgv: ["--import", "tsx"] });
  const reply = <T>() => new Promise<T>((resolve, reject) => { child.once("message", m => resolve(m as T)); child.once("exit", () => reject(new Error("The server process stopped"))); });
  const usage = () => { const answer = reply<Usage>(); child.send("usage"); return answer; };
  const { base, origin, clubId, password } = await reply<Ready>();
  // After start-up, so PostgreSQL (already running) keeps the other cores, as it would on its own machine.
  await new Promise(resolve => spawn("taskset", ["-acp", `0-${cores - 1}`, String(child.pid)], { stdio: "ignore" }).on("exit", resolve).on("error", resolve));
  console.log(`${students} students, app on ${cores} core(s), ${delay} ms to the database${withBoard ? "" : ", leaderboard not requested"}`);

  let samples: Array<{ ms: number; status: number; route: string }> = [];
  const timed = async (b: Browser, method: string, route: string, body?: unknown) => {
    const start = performance.now(); let status = 0;
    try { status = (await b.request(method, route, body)).status; } catch { /* status 0: connection failed */ }
    samples.push({ ms: performance.now() - start, status, route: route.replace(/\d+/g, ":id") }); return status;
  };
  const report = async (name: string, startedAt: number) => {
    const seconds = (performance.now() - startedAt) / 1000, sorted = samples.map(s => s.ms).sort((a, b) => a - b);
    const at = (p: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0);
    const statuses: Record<string, number> = {}; for (const s of samples) statuses[s.status] = (statuses[s.status] ?? 0) + 1;
    const u = await usage();
    console.log(`${name.padEnd(10)} ${samples.length} requests in ${seconds.toFixed(0)} s (${(samples.length / seconds).toFixed(0)}/s) | p50 ${at(.5)} p95 ${at(.95)} p99 ${at(.99)} max ${at(1)} ms | status ${JSON.stringify(statuses)} | app CPU ${(u.cpuMs / seconds / 10).toFixed(0)}% of a core, ${u.rssMb.toFixed(0)} MB, event loop p99 ${u.loopP99Ms.toFixed(0)} ms`);
    const routes = [...new Set(samples.map(s => s.route))].map(route => { const mine = samples.filter(s => s.route === route); return { route, ms: Math.round(mine.reduce((sum, s) => sum + s.ms, 0) / mine.length), failed: mine.filter(s => s.status === 0 || s.status >= 500).length }; });
    if (routes.length > 1) console.log(`           mean per route: ${routes.sort((a, b) => b.ms - a.ms).map(r => `${r.route} ${r.ms} ms${r.failed ? ` (${r.failed} failed)` : ""}`).join(", ")}`);
    samples = [];
  };
  const chat = `/api/clubs/${clubId}/world/messages`;
  await usage();
  try {
    // Three anonymous requests each, paced to stay inside the 300 a minute that anonymous traffic has per address.
    let started = performance.now();
    const browsers = await Promise.all(Array.from({ length: students }, async (_, i) => {
      await sleep(i * 700); const b = new Browser(base, origin);
      await timed(b, "GET", "/api/user"); await timed(b, "GET", "/api/csrf");
      await timed(b, "POST", "/api/login", { username: `load_${i + 1}`, password }); return b;
    }));
    await report("sign-in", started); // each student's first /api/user is a 401 by design

    started = performance.now();
    await Promise.all(browsers.map(async (b, i) => {
      await sleep(i / students * 5000);
      await Promise.all(["/api/user", "/api/coach/notifications", "/api/clubs/sharing", `/api/clubs/${clubId}`, ...withBoard ? [`/api/clubs/${clubId}/world/leaderboard`] : [], chat].map(route => timed(b, "GET", route)));
    }));
    await report("open page", started);

    started = performance.now(); const end = started + 60_000;
    await Promise.all(browsers.map(async (b, i) => {
      await sleep(i / students * 5000);
      for (let n = 0; performance.now() < end; n++) {
        const next = performance.now() + 5000;
        if (n === i % 12) await timed(b, "POST", chat, { body: "Synthetic hello" }); // one message a minute each
        await timed(b, "GET", chat); await sleep(Math.max(0, next - performance.now()));
      }
    }));
    await report("polling", started);

    started = performance.now(); let left = 4000;
    await Promise.all(Array.from({ length: 50 }, async (_, w) => { while (left-- > 0) await timed(browsers[(left + w) % students], "GET", chat); }));
    await report("flat out", started); // not realistic traffic: shows the spare capacity
  } finally { const closed = new Promise(resolve => child.once("exit", resolve)); child.send("stop"); await closed; }
}

const args = process.argv.slice(2);
if (args[0] === "--serve") await serve(Number(args[1]), Number(args[2]));
else await main(Number(args[0] ?? 60), Number(args[1] ?? 1), Number(args[2] ?? 0));
