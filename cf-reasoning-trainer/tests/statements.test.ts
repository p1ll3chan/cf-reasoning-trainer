// S1 Codeforces statements. The parser runs against pages saved once from codeforces.com
// (tests/fixtures/codeforces, fetched 2026-12-20), never the live site. The service runs against a
// fake fetch so every state (OK, NOT_FOUND, BLOCKED, timeout, PARSE_FAILED, cache) is deterministic.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { looksTruncated, parseHtml, parseStatements, sampleText } from "../server/statements/parse";
import { allowedImageUrl } from "../server/statements/images";
import { Browser, testApi, testDatabase } from "./helpers";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/codeforces/${name}`, import.meta.url), "utf8");
const one = (name: string) => { const all = parseStatements(fixture(name)); assert.equal(all.length, 1); return all[0]; };

test("4A Watermelon (legacy): <i> variables and entities, no $$$ math, one sample", () => {
  const p = one("problem-4A.html");
  assert.deepEqual([p.index, p.title, p.timeLimit, p.memoryLimit], ["A", "Watermelon", "1 second", "64 megabytes"]);
  assert.deepEqual(p.samples, [{ input: "8", output: "YES", truncated: false }]);
  assert.doesNotMatch(p.statementHtml + p.inputSpecHtml, /\$\$\$/, "legacy statements carry no math delimiters");
  assert.match(p.inputSpecHtml, /<i>w<\/i>/);
  assert.match(p.inputSpecHtml, /&le;|≤/, "comparison entities survive");
  assert.match(p.noteHtml, /2 and 6 kilos/);
});

test("71A Way Too Long Words (legacy): multiple samples, specs are not the sample", () => {
  const p = one("problem-71A.html");
  assert.equal(p.title, "Way Too Long Words");
  assert.equal(p.samples.length, 1);
  assert.equal(p.samples[0].input, "4\nword\nlocalization\ninternationalization\npneumonoultramicroscopicsilicovolcanoconiosis");
  assert.equal(p.samples[0].output, "word\nl10n\ni18n\np43s");
  assert.doesNotMatch(p.inputSpecHtml, /localization/, "input FORMAT is not the sample input (selector collision)");
  assert.doesNotMatch(p.outputSpecHtml, /l10n/);
  assert.doesNotMatch(p.inputSpecHtml, /section-title/, "the 'Input' heading is dropped");
});

test("231A Team: two samples with <br> line breaks keep every newline", () => {
  const p = one("problem-231A.html");
  assert.deepEqual(p.samples.map(s => s.input), ["3\n1 1 0\n1 1 1\n1 0 0", "2\n1 0 0\n0 1 1"]);
  assert.deepEqual(p.samples.map(s => s.output), ["2", "1"]);
});

test("158A Next Round: two-line input format", () => {
  const p = one("problem-158A.html");
  assert.deepEqual(p.samples, [{ input: "8 5\n10 9 8 7 7 7 5 5", output: "6", truncated: false }, { input: "4 2\n0 0 0 0", output: "0", truncated: false }]);
  assert.match(p.inputSpecHtml, /two integers/);
});

test("contest 2160 (Oct 2025, multi-testcase): $$$ math and test-example-line samples, all problems from one page", () => {
  const all = parseStatements(fixture("contest-2160.html"));
  assert.deepEqual(all.map(p => p.index), ["A", "B", "C", "D", "E", "F", "G1", "G2"]);
  const a = all[0];
  assert.equal(a.title, "MEX Partition");
  assert.equal(a.samples[0].input, "2\n3\n0 0 0\n2\n1 2", "lines joined with newlines, not glued together");
  assert.equal(a.samples[0].output, "1\n0");
  assert.match(a.statementHtml, /\$\$\$\\operatorname\{mex\}\$\$\$/, "math delimiters are kept for the client's KaTeX pass");
  assert.match(a.inputSpecHtml, /\$\$\$1 \\le t \\le 100\$\$\$/);
  assert.equal(all[1].timeLimit, "1.5 seconds");
});

test("1328D Carousel: raw-text sample with a leading newline and a trailing space, image rewritten to the proxy", () => {
  const p = one("problem-1328D.html");
  assert.equal(p.samples[0].input, "4\n5\n1 2 1 2 2\n6\n1 2 2 1 2 2\n5\n1 2 1 2 3\n3\n10 10 10");
  assert.ok(p.samples[0].output.endsWith("1\n1 1 1 "), "trailing space on a line is preserved");
  const img = /<img[^>]*src="([^"]+)"/.exec(p.statementHtml);
  assert.ok(img, "the statement image is kept");
  assert.equal(img[1], "/api/cf-image?src=" + encodeURIComponent("https://espresso.codeforces.com/5f0abcb2b32c9fef617aad2d2ebe407b1a413369.png"));
});

test("sample extraction: line divs, <br>, CRLF, entities; truncation marker", () => {
  const pre = (html: string) => parseHtml(`<pre>${html}</pre>`).querySelector("pre")!;
  assert.equal(sampleText(pre('<div class="test-example-line test-example-line-0">3</div><div class="test-example-line test-example-line-1">1 2 3</div><div class="test-example-line">4 5 6</div>')), "3\n1 2 3\n4 5 6");
  assert.equal(sampleText(pre("1 &lt; 2<br />x&amp;y<br />")), "1 < 2\nx&y");
  assert.equal(sampleText(pre("a\r\nb\r\n")), "a\nb");
  assert.equal(looksTruncated("5\n1 2 3 ..."), true);
  assert.equal(looksTruncated("5\n1 2 3\n..."), true);
  assert.equal(looksTruncated("5\n1 2 3"), false);
});

test("pages without statements fail to parse instead of returning empty problems", () => {
  assert.throws(() => parseStatements("<html><body><div class='datatable'>Problemset</div></body></html>"), /no .problem-statement/);
});

test("image allowlist: Codeforces hosts only, no other schemes, IPs, ports or credentials", () => {
  assert.equal(allowedImageUrl("/predownloaded/aa/bb.png")?.toString(), "https://codeforces.com/predownloaded/aa/bb.png");
  assert.equal(allowedImageUrl("//espresso.codeforces.com/x.png")?.toString(), "https://espresso.codeforces.com/x.png");
  for (const bad of ["https://evil.test/x.png", "https://codeforces.com.evil.test/x.png", "file:///etc/passwd", "javascript:alert(1)", "http://127.0.0.1/x.png",
    "https://169.254.169.254/latest", "https://codeforces.com:8080/x.png", "https://user:pw@codeforces.com/x.png", "data:image/png;base64,AAAA"])
    assert.equal(allowedImageUrl(bad), null, bad);
});

type Reply = { status: number; body?: string; headers?: Record<string, string> };
function fakeFetch(routes: Record<string, Reply | Reply[] | Error>) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL) => {
    const url = String(input); calls.push(url);
    let route = routes[url];
    if (!route) return new Response("", { status: 302, headers: { location: "https://codeforces.com/" } });
    if (route instanceof Error) throw route;
    if (Array.isArray(route)) route = route.length > 1 ? route.shift()! : route[0];
    return new Response(route.status >= 300 && route.status < 400 ? null : route.body ?? "", { status: route.status, headers: route.headers });
  }) as typeof fetch;
  return { fetchImpl, calls };
}
const gate = { acquire: async () => {}, defer: async () => {} };

test("statement API: states, permanent cache, contest-level warming, image proxy", { timeout: 120_000 }, async t => {
  const db = await testDatabase(); const { pool } = db.database;
  await pool.query(`insert into cf_problems(key,contest_id,problem_index,name,type,rating,in_problemset,url,tags) values
    ('c:2160:A',2160,'A','MEX Partition','PROGRAMMING',800,true,'https://codeforces.com/problemset/problem/2160/A','{math}'),
    ('c:4:A',4,'A','Watermelon','PROGRAMMING',800,true,'https://codeforces.com/problemset/problem/4/A','{brute force,math}')`);
  const challenge: Reply = { status: 403, body: "<title>Just a moment...</title>", headers: { "cf-mitigated": "challenge", "cf-ray": "test-ray" } };
  const net = fakeFetch({
    "https://codeforces.com/contest/2160/problems": { status: 200, body: fixture("contest-2160.html") },
    "https://codeforces.com/problemset/problem/4/A": { status: 200, body: fixture("problem-4A.html") },
    "https://codeforces.com/contest/7/problems": challenge,
    "https://codeforces.com/contest/8/problems": { status: 200, body: "<html><body>maintenance</body></html>" },
    "https://codeforces.com/contest/9/problems": new DOMException("timed out", "TimeoutError") as unknown as Error,
    "https://espresso.codeforces.com/ok.png": { status: 200, body: "PNGDATA", headers: { "content-type": "image/png" } },
    "https://espresso.codeforces.com/hop.png": { status: 302, headers: { location: "https://evil.test/x.png" } },
    "https://espresso.codeforces.com/page.png": { status: 200, body: "<svg onload=alert(1)>", headers: { "content-type": "image/svg+xml" } },
  });
  const logs: Array<Record<string, unknown>> = []; let later = 0;
  const api = await testApi(db.config, db.database, undefined, { gate, fetchImpl: net.fetchImpl, sleep: async () => {}, log: e => { logs.push(e); }, now: () => Date.now() + later });
  const b = new Browser(api.base, db.config.APP_ORIGIN);
  try {
    assert.equal((await b.request("GET", "/api/problems/2160/A")).status, 401, "signed-in users only");
    await b.register();
    await t.test("invalid ids are rejected before any network call", async () => {
      for (const bad of ["/api/problems/0/A", "/api/problems/123456/A", "/api/problems/2160/a", "/api/problems/2160/AB", "/api/problems/x/A", "/api/problems/2160/A1x"])
        assert.equal((await b.request("GET", bad)).status, 400, bad);
      assert.equal(net.calls.length, 0);
    });
    await t.test("OK from the contest page warms every problem of the contest; the second request makes no outbound call", async () => {
      const first = await b.request("GET", "/api/problems/2160/A");
      assert.equal(first.status, 200);
      assert.deepEqual([first.data.title, first.data.cached, first.data.rating, first.data.tags, first.data.sourceUrl],
        ["MEX Partition", false, 800, ["math"], "https://codeforces.com/problemset/problem/2160/A"]);
      assert.equal(first.data.samples[0].input, "2\n3\n0 0 0\n2\n1 2");
      const before = net.calls.length;
      const again = await b.request("GET", "/api/problems/2160/A");
      const sibling = await b.request("GET", "/api/problems/2160/G2");
      assert.deepEqual([again.data.cached, sibling.status, sibling.data.cached, sibling.data.index], [true, 200, true, "G2"]);
      assert.equal(net.calls.length, before, "served from the permanent cache");
      assert.equal((await pool.query("select count(*)::int as n from cf_statements where contest_id=2160")).rows[0].n, 8);
    });
    await t.test("a problemset-only fallback works when the contest page has no such index", async () => {
      const r = await b.request("GET", "/api/problems/4/A");
      assert.equal(r.status, 200); assert.equal(r.data.title, "Watermelon");
      assert.ok(net.calls.includes("https://codeforces.com/contest/4/problems") && net.calls.includes("https://codeforces.com/problemset/problem/4/A"));
    });
    await t.test("missing problem is NOT_FOUND (and briefly negative-cached), not a 200 with empty fields", async () => {
      const r = await b.request("GET", "/api/problems/3/Z");
      assert.deepEqual([r.status, r.data.code], [404, "NOT_FOUND"]);
      const before = net.calls.length;
      assert.equal((await b.request("GET", "/api/problems/3/Z")).status, 404);
      assert.equal(net.calls.length, before, "negative cache");
    });
    await t.test("a Cloudflare challenge is BLOCKED with metadata to fall back on, logged, and not asked again for 15 minutes", async () => {
      const before = net.calls.length;
      const r = await b.request("GET", "/api/problems/7/A");
      assert.deepEqual([r.status, r.data.code], [503, "BLOCKED"]);
      assert.equal(r.data.meta.sourceUrl, "https://codeforces.com/problemset/problem/7/A");
      assert.doesNotMatch(JSON.stringify(r.data), /Just a moment/, "no upstream HTML in the response");
      assert.equal(net.calls.length - before, 1, "a refusal is not retried");
      assert.ok(logs.some(l => l.event === "cf_statement_blocked" && l.cfRay === "test-ray" && l.cfMitigated === "challenge"));
      assert.equal((await b.request("GET", "/api/problems/10/A")).data.code, "BLOCKED", "other problems answer at once too");
      assert.equal((await b.request("GET", "/api/problems/2160/A")).status, 200, "saved statements still open");
      assert.equal(net.calls.length - before, 1);
      later = 16 * 60_000; await b.request("GET", "/api/problems/7/A");
      assert.equal(net.calls.length - before, 2, "tried again later"); later *= 2;
    });
    await t.test("a page without statements is PARSE_FAILED; a timeout is UPSTREAM_TIMEOUT", async () => {
      const parseFail = await b.request("GET", "/api/problems/8/A");
      // The contest page did not parse, so the single page is tried; it is a redirect to home, i.e. no such problem.
      assert.equal(parseFail.data.code, "NOT_FOUND");
      net.calls.length = 0;
      const routes = fakeFetch({ "https://codeforces.com/contest/11/problems": { status: 200, body: "<html>maintenance</html>" },
        "https://codeforces.com/problemset/problem/11/A": { status: 200, body: "<html><body>new layout</body></html>" } });
      const api2 = await testApi(db.config, db.database, undefined, { gate, fetchImpl: routes.fetchImpl, sleep: async () => {}, log: e => { logs.push(e); } });
      const b2 = new Browser(api2.base, db.config.APP_ORIGIN); await b2.register();
      try {
        const r = await b2.request("GET", "/api/problems/11/A");
        assert.deepEqual([r.status, r.data.code], [502, "PARSE_FAILED"]);
        assert.ok(logs.some(l => l.event === "cf_statement_parse_failed"));
      } finally { await api2.close(); }
      const timeout = await b.request("GET", "/api/problems/9/A");
      assert.deepEqual([timeout.status, timeout.data.code], [504, "UPSTREAM_TIMEOUT"]);
    });
    await t.test("image proxy: allowlisted raster images only, redirects re-checked, cached", async () => {
      const ok = await fetch(`${api.base}/api/cf-image?src=${encodeURIComponent("https://espresso.codeforces.com/ok.png")}`, { headers: { cookie: b.cookie } });
      assert.equal(ok.status, 200); assert.equal(ok.headers.get("content-type"), "image/png"); assert.equal(await ok.text(), "PNGDATA");
      assert.match(ok.headers.get("content-security-policy") ?? "", /sandbox/);
      const before = net.calls.length;
      await fetch(`${api.base}/api/cf-image?src=${encodeURIComponent("https://espresso.codeforces.com/ok.png")}`, { headers: { cookie: b.cookie } });
      assert.equal(net.calls.length, before, "cached");
      for (const src of ["https://evil.test/x.png", "https://espresso.codeforces.com/hop.png", "https://espresso.codeforces.com/page.png", "http://127.0.0.1:5000/api/user"]) {
        const r = await fetch(`${api.base}/api/cf-image?src=${encodeURIComponent(src)}`, { headers: { cookie: b.cookie } });
        assert.equal(r.status, 404, src);
      }
      assert.ok(!net.calls.some(c => c.includes("evil.test") || c.includes("127.0.0.1")), "never fetched outside the allowlist");
    });
  } finally { await api.close(); await db.close(); }
});
