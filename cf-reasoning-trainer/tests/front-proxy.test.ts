// The Vercel address in front of the server: visitor addresses only on Vercel's proven word, and no redirect loops.
import { test } from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { readFileSync } from "node:fs";
import { createServer, request } from "node:http";
import { frontProxy, PROXY_HEADER } from "../server/middlewares/front-proxy";
import { readConfig } from "../server/config";

const SECRET = "k".repeat(64), ORIGIN = "https://club.example.invalid";
async function serve(secret?: string) {
  const app = express(); app.set("trust proxy", "loopback");
  app.use(frontProxy({ APP_ORIGIN: ORIGIN, PROXY_SECRET: secret }));
  app.use((req, res) => { res.json({ ip: req.ip, leaked: PROXY_HEADER in req.headers }); });
  const server = createServer(app); await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  // The stand-in for Caddy: it replaces x-forwarded-for with the address that connected to it.
  const get = (path: string, headers: Record<string, string> = {}, method = "GET") => new Promise<{ status: number; location?: string; body: { ip: string; leaked: boolean } | null }>((resolve, reject) => {
    const r = request({ port, host: "127.0.0.1", path, method, headers: { host: "server.example.invalid", accept: "text/html", "x-forwarded-for": "198.51.100.1", ...headers } }, res => {
      let text = ""; res.on("data", d => { text += d; }); res.on("end", () => resolve({ status: res.statusCode!, location: res.headers.location, body: res.statusCode === 200 ? JSON.parse(text) : null })); });
    r.on("error", reject); r.end(); });
  return { get, close: () => new Promise<void>(r => server.close(() => r())) };
}

test("front proxy: the visitor's address counts only with the right secret", async () => {
  const s = await serve(SECRET);
  try {
    const vercel = { "x-vercel-id": "bom1::x", "x-vercel-forwarded-for": "203.0.113.9" };
    assert.deepEqual((await s.get("/api/user", { ...vercel, [PROXY_HEADER]: SECRET })).body, { ip: "203.0.113.9", leaked: false });
    assert.equal((await s.get("/api/user", { ...vercel, "x-vercel-forwarded-for": "2001:db8::5", [PROXY_HEADER]: SECRET })).body!.ip, "2001:db8::5");
    for (const wrong of [{}, { [PROXY_HEADER]: "k".repeat(63) }, { [PROXY_HEADER]: "$PROXY_SECRET" }] as Record<string, string>[]) assert.deepEqual((await s.get("/api/user", { ...vercel, ...wrong })).body, { ip: "198.51.100.1", leaked: false }, "a faked address is ignored");
    assert.equal((await s.get("/api/user", { ...vercel, "x-vercel-forwarded-for": "1.2.3.4, 5.6.7.8", [PROXY_HEADER]: SECRET })).body!.ip, "198.51.100.1", "only one plain address");
  } finally { await s.close(); }
});

test("front proxy: pages at the server's own address go to the public one; Vercel, the API and health checks never do", async () => {
  const s = await serve(SECRET);
  try {
    const page = await s.get("/clubs/1?tab=blitz"); assert.deepEqual([page.status, page.location], [302, `${ORIGIN}/clubs/1?tab=blitz`]);
    assert.equal((await s.get("//evil.example/x")).location, `${ORIGIN}//evil.example/x`, "always the public host");
    assert.equal((await s.get("/", { "x-vercel-id": "bom1::x" })).status, 200, "a wrong secret in Vercel must not loop");
    assert.equal((await s.get("/", { "x-vercel-id": "bom1::x", "x-vercel-forwarded-for": "203.0.113.9", [PROXY_HEADER]: SECRET })).status, 200);
    for (const [path, headers, method] of [["/api/csrf", {}, "GET"], ["/healthz", {}, "GET"], ["/assets/a.js", { accept: "*/*" }, "GET"], ["/", {}, "POST"], ["/", { host: "club.example.invalid" }, "GET"]] as const) assert.equal((await s.get(path, headers, method)).status, 200, path);
  } finally { await s.close(); }
});

test("front proxy: without a secret nothing changes, and a secret needs the trusted proxy setting", async () => {
  const s = await serve();
  try {
    assert.equal((await s.get("/")).status, 200);
    assert.equal((await s.get("/", { "x-vercel-forwarded-for": "203.0.113.9", [PROXY_HEADER]: "" })).body!.ip, "198.51.100.1");
  } finally { await s.close(); }
  const env = { APP_ORIGIN: ORIGIN, DATABASE_URL: "postgresql://a:b@127.0.0.1/c", DATABASE_ID: "00000000-0000-4000-8000-000000000000", SESSION_SECRET: "s".repeat(50), PROXY_SECRET: SECRET };
  assert.throws(() => readConfig({ ...env, TRUST_PROXY: "none" }), /PROXY_SECRET requires/); assert.throws(() => readConfig({ ...env, TRUST_PROXY: "loopback", PROXY_SECRET: "short" }), /PROXY_SECRET/);
  assert.equal(readConfig({ ...env, TRUST_PROXY: "loopback" }).PROXY_SECRET, SECRET);
  const { routes: [route] } = JSON.parse(readFileSync(new URL("../../vercel-link/vercel.json", import.meta.url), "utf8"));
  assert.equal(route.transforms[0].target.key, PROXY_HEADER); assert.deepEqual(route.transforms[0].env, ["PROXY_SECRET"]);
});
