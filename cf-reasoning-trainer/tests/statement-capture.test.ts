// C8 statement capture: the helper extension's page reader, the URL check shared by workspace and server,
// the capture endpoint (untrusted HTML, D65 privacy, never the shared cache) and the helper download.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { parseHtml, parseStatements, restoreCapturedMath } from "../server/statements/parse";
import { capturedProblem } from "../shared/statements";
import { crc32, manifestFor } from "../server/extension/package";
import { Browser, testApi, testDatabase } from "./helpers";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/codeforces/${name}`, import.meta.url), "utf8");
const extractSource = readFileSync(new URL("../extension/extract.js", import.meta.url), "utf8");
function extract(html: string) {
  const sandbox: { globalThis?: unknown; cpteamExtract?: (root: unknown) => { ok: boolean; html?: string; reason?: string } } = {};
  sandbox.globalThis = sandbox; vm.runInNewContext(extractSource, sandbox);
  return JSON.parse(JSON.stringify(sandbox.cpteamExtract!(parseHtml(html)))) as { ok: boolean; html?: string; reason?: string }; // out of the VM realm
}

test("helper page reader: the statement HTML parses with the server parser; challenge pages give nothing", () => {
  const found = extract(fixture("problem-4A.html"));
  assert.ok(found.ok && found.html);
  const parsed = parseStatements(found.html!);
  assert.deepEqual([parsed[0].index, parsed[0].title, parsed[0].samples[0]], ["A", "Watermelon", { input: "8", output: "YES", truncated: false }]);
  assert.doesNotMatch(found.html!, /<script/i, "only the statement, not the page around it");
  assert.deepEqual(extract("<html><title>Just a moment...</title><body>checking</body></html>"), { ok: false, reason: "no-statement" });
  assert.deepEqual(extract(`<div class="problem-statement">${"x".repeat(520 * 1024)}</div>`), { ok: false, reason: "too-large" });
});

test("captured math: MathJax's rendered spans become Codeforces TeX again (exponents kept)", () => {
  // As the browser shows a page after MathJax ran (2195B, 2026-12-24): preview spans, an empty frame and the TeX script.
  const mj = (n: number, preview: string, tex: string, display = false) =>
    `<span class="MathJax_Preview" style="color: inherit;"><span class="MJXp-math">${preview}</span></span>`
    + `<span class="MathJax MathJax_Processing" id="MathJax-Element-${n}-Frame" tabindex="0"></span>`
    + `<script type="math/tex${display ? "; mode=display" : ""}" id="MathJax-Element-${n}">${tex}</script>`;
  const page = `<div class="problemindexholder" problemindex="B"><div class="ttypography"><div class="problem-statement">`
    + `<div class="header"><div class="title">B. Sorting</div><div class="time-limit"><div class="property-title">time limit per test</div>1 second</div>`
    + `<div class="memory-limit"><div class="property-title">memory limit per test</div>256 megabytes</div></div>`
    + `<div><p>Given ${mj(1, "a", "a")} with ${mj(2, "a<b", "a < b")}.</p>${mj(3, "x", "\\sum x_i", true)}</div>`
    + `<div class="input-specification"><div class="section-title">Input</div><p>(${mj(4, "1≤t≤10<span class=\"MJXp-script\">4</span>", "1 \\le t \\le 10^4")})</p></div>`
    + `<div class="output-specification"><div class="section-title">Output</div><p>YES or NO</p></div>`
    + `<div class="sample-tests"><div class="sample-test"><div class="input"><pre>1</pre></div><div class="output"><pre>YES</pre></div></div></div></div></div></div>`;
  const [one] = parseStatements(restoreCapturedMath(page));
  assert.match(one.inputSpecHtml, /\$\$\$1 \\le t \\le 10\^4\$\$\$/);
  assert.match(one.statementHtml, /\$\$\$a &lt; b\$\$\$/, "TeX is escaped as text");
  assert.match(one.statementHtml, /\$\$\$\$\$\$\\sum x_i\$\$\$\$\$\$/, "display math keeps the display delimiters");
  assert.doesNotMatch(one.statementHtml + one.inputSpecHtml, /MathJax|MJXp/, "no rendered copies left");
  const plain = fixture("problem-4A.html");
  assert.equal(restoreCapturedMath(plain), plain, "pages without math scripts are unchanged");
});

test("captured page URLs: only the two Codeforces problem page kinds", () => {
  assert.deepEqual(capturedProblem("https://codeforces.com/problemset/problem/4/A"), { contestId: 4, index: "A" });
  assert.deepEqual(capturedProblem("https://www.codeforces.com/contest/2209/problem/B2/"), { contestId: 2209, index: "B2" });
  for (const bad of ["http://codeforces.com/problemset/problem/4/A", "https://codeforces.com.evil.test/problemset/problem/4/A", "https://evil.test/problemset/problem/4/A",
    "https://codeforces.com/gym/100001/problem/A", "https://codeforces.com/contest/4/problems", "https://codeforces.com/problemset/problem/4/a", "not a url"])
    assert.equal(capturedProblem(bad), null, bad);
});

test("helper zip: CRC-32 and a manifest limited to this site", () => {
  assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
  const manifest = JSON.parse(manifestFor(readFileSync(new URL("../extension/manifest.json", import.meta.url), "utf8"), "https://club.example.org"));
  assert.deepEqual(manifest.host_permissions, ["https://club.example.org/*"]);
  const app = manifest.content_scripts.find((s: { js: string[] }) => s.js.includes("app.js"));
  const cf = manifest.content_scripts.find((s: { js: string[] }) => s.js.includes("codeforces.js"));
  assert.deepEqual(app.matches, ["https://club.example.org/*"]);
  assert.ok(cf.matches.every((m: string) => /^https:\/\/(www\.)?codeforces\.com\/(problemset\/problem|contest\/\*\/problem)\/\*$/.test(m)), "Codeforces problem pages only");
  assert.equal(manifest.permissions, undefined, "no extra permissions (no cookies, tabs, storage)");
});

test("capture API: untrusted page checked, private to the capturer, never the shared cache", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database;
  await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags) values
    ('c:4:A',4,'A','Watermelon','PROGRAMMING',800,true,'https://codeforces.com/problemset/problem/4/A','{math}')`);
  const calls: string[] = [];
  const blocked = (async (input: string | URL) => { calls.push(String(input));
    return new Response("<title>Just a moment...</title>", { status: 403, headers: { "cf-mitigated": "challenge" } }); }) as typeof fetch;
  const api = await testApi(db.config, db.database, undefined, { gate: { acquire: async () => {}, defer: async () => {} }, fetchImpl: blocked, sleep: async () => {}, log: () => {} });
  const a = new Browser(api.base, db.config.APP_ORIGIN), b = new Browser(api.base, db.config.APP_ORIGIN);
  const page = extract(fixture("problem-4A.html")).html!;
  const body = (over: Record<string, unknown> = {}) => ({ url: "https://codeforces.com/problemset/problem/4/A", html: page, extensionVersion: "1.0.0", ...over });
  const capture = async (who: Browser, payload: unknown, route = "/api/problems/4/A/capture", headers?: Record<string, string | null>) => { return who.request("POST", route, payload, headers); };
  try {
    assert.equal((await a.request("POST", "/api/problems/4/A/capture", body())).status, 403, "signed-out (no session, no CSRF)");
    const { response } = await a.register(); assert.equal(response.status, 201);
    await b.register();
    assert.equal((await a.request("GET", "/api/problems/4/A")).data.code, "BLOCKED");

    await t.test("CSRF is required", async () => {
      assert.equal((await capture(a, body(), undefined, { "X-CSRF-Token": null })).status, 403);
    });
    await t.test("a matching page is stored for the capturer and served from then on without a fetch", async () => {
      const r = await capture(a, body());
      assert.equal(r.status, 200, r.text);
      assert.deepEqual([r.data.title, r.data.source, r.data.samples[0].input, r.data.sourceUrl], ["Watermelon", "capture", "8", "https://codeforces.com/problemset/problem/4/A"]);
      const before = calls.length;
      const again = await a.request("GET", "/api/problems/4/A");
      assert.deepEqual([again.status, again.data.source], [200, "capture"]);
      assert.equal(calls.length, before, "no outbound request once captured");
      assert.equal((await capture(a, body({ url: "https://codeforces.com/contest/4/problem/A" }))).status, 200, "contest page form");
    });
    await t.test("D65: another student never sees it, and the shared cache is untouched", async () => {
      assert.equal((await b.request("GET", "/api/problems/4/A")).data.code, "BLOCKED");
      assert.equal((await pool.query("select count(*)::int as n from cf_statements where contest_id=4")).rows[0].n, 0);
    });
    await t.test("pages that aren't this problem's Codeforces page are refused", async () => {
      for (const [label, payload, status] of [
        ["other problem in the URL", body({ url: "https://codeforces.com/problemset/problem/4/B" }), 422],
        ["not Codeforces", body({ url: "https://evil.test/problemset/problem/4/A" }), 422],
        ["another problem's statement", body({ html: extract(fixture("problem-71A.html")).html }), 422],
        ["no statement", body({ html: "<div>hello</div>" }), 422],
        ["extra fields", body({ userId: 1 }), 400],
        ["bad version", body({ extensionVersion: "<script>" }), 400],
        ["over 512 KB", body({ html: page + " ".repeat(513 * 1024) }), 400],
      ] as const) assert.equal((await capture(a, payload)).status, status, label);
      assert.equal((await capture(a, body({ html: "x".repeat(700 * 1024) }))).status, 413, "over the route's body limit");
      assert.equal((await capture(a, body(), "/api/problems/4/a/capture")).status, 400, "invalid id");
    });
    await t.test("the server's own cache wins over a capture", async () => {
      const own = { ...parseStatements(page)[0], title: "Server copy" };
      await pool.query("insert into cf_statements(contest_id,problem_index,payload) values(4,'A',$1)", [JSON.stringify(own)]);
      const r = await a.request("GET", "/api/problems/4/A");
      assert.deepEqual([r.data.title, r.data.source], ["Server copy", "codeforces"]);
      await pool.query("delete from cf_statements where contest_id=4");
    });
    await t.test("a capture saved with MathJax's rendered spans is ignored, so the helper is offered again", async () => {
      await pool.query(`update cf_statement_captures set payload = jsonb_set(payload, '{inputSpecHtml}', to_jsonb('<span class="MathJax_Preview">104</span>'::text)) where contest_id=4 and problem_index='A'`);
      assert.equal((await a.request("GET", "/api/problems/4/A")).data.code, "BLOCKED", "treated as absent, so the helper is offered again");
    });
    await t.test("captures are rate-limited per user", async () => {
      let status = 0;
      for (let i = 0; i < 12 && status !== 429; i++) status = (await capture(a, body())).status; // 10 per 10 minutes
      assert.equal(status, 429);
    });
    await t.test("the helper download is signed-in only and names this site", async () => {
      assert.equal((await fetch(`${api.base}/api/extension/myicpcteam-helper.zip`)).status, 401);
      const zip = await fetch(`${api.base}/api/extension/myicpcteam-helper.zip`, { headers: { cookie: b.cookie } });
      assert.equal(zip.status, 200); assert.equal(zip.headers.get("content-type"), "application/zip");
      const bytes = Buffer.from(await zip.arrayBuffer());
      assert.equal(bytes.readUInt32LE(0), 0x04034b50);
      for (const name of ["manifest.json", "background.js", "app.js", "codeforces.js", "extract.js", "README.md"]) assert.ok(bytes.includes(`myicpcteam-helper/${name}`), name);
      assert.ok(bytes.includes(`"${new URL(db.config.APP_ORIGIN).origin}/*"`), "manifest and relay point at this site");
      assert.ok(!bytes.includes("13-201-24-74.sslip.io"), "no other deployment's address");
    });
    await t.test("captures are deleted with the user", async () => {
      await pool.query("delete from users where id=(select user_id from cf_statement_captures limit 1)");
      assert.equal((await pool.query("select count(*)::int as n from cf_statement_captures")).rows[0].n, 0);
    });
  } finally { await api.close(); await db.close(); }
});
