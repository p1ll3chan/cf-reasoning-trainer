// S1 Codeforces statements: permanent cache in Postgres, contest-level fetching, one shared request
// gate (the same cf_api_gate row the API client uses, so all outbound Codeforces traffic from every
// instance is serialised at >= 2.2 s apart), and failure states that say what went wrong.
import type { Pool } from "pg";
import type { RequestGate } from "../codeforces/client";
import { isChallengePage, parseStatements, restoreCapturedMath, StatementParseError, type ParsedStatement } from "./parse";
import { allowedImageUrl, IMAGE_HOSTS, IMAGE_LIMITS } from "./images";
import { capturedProblem } from "../../shared/statements";
export { capturedProblem };

export type StatementCode = "OK" | "NOT_FOUND" | "BLOCKED" | "UPSTREAM_TIMEOUT" | "UPSTREAM_ERROR" | "PARSE_FAILED";
export const STATEMENT_STATUS: Record<Exclude<StatementCode, "OK">, number> = { NOT_FOUND: 404, BLOCKED: 503, UPSTREAM_TIMEOUT: 504, UPSTREAM_ERROR: 502, PARSE_FAILED: 502 };
const MESSAGES: Record<Exclude<StatementCode, "OK">, string> = {
  NOT_FOUND: "Codeforces has no such problem.",
  BLOCKED: "Codeforces is refusing automated requests from this server right now, so the statement can't be loaded here. Open it on Codeforces.",
  UPSTREAM_TIMEOUT: "Codeforces didn't answer in time. Try again in a minute.",
  UPSTREAM_ERROR: "Codeforces returned an error. Try again in a minute.",
  PARSE_FAILED: "The Codeforces page loaded but its layout wasn't recognised. Open it on Codeforces.",
};
export type ProblemMeta = { contestId: number; index: string; title: string | null; rating: number | null; tags: string[]; sourceUrl: string };
export class StatementError extends Error {
  constructor(public code: Exclude<StatementCode, "OK">, public meta: ProblemMeta) { super(MESSAGES[code]); }
  get status() { return STATEMENT_STATUS[this.code]; }
}
export type Statement = ParsedStatement & { contestId: number; rating: number | null; tags: string[]; sourceUrl: string; retrievedAt: string; cached: boolean;
  /** "capture": the reader's own browser sent it with the C8 extension (D65: only they see it). */
  source: "codeforces" | "capture" };
export const CAPTURE_HTML_LIMIT = 512 * 1024;
export class CaptureError extends Error { status = 422; }

const HEADERS = {
  "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
  Referer: "https://codeforces.com/",
};
const NOT_FOUND_TTL_MS = 10 * 60_000;
/** Codeforces blocks this server for hours at a time. After one block nobody waits for another try until this has passed,
 *  and the shared Codeforces turns stay free for syncs. */
const BLOCKED_TTL_MS = 15 * 60_000;

type Fetched = { kind: "ok"; body: string } | { kind: Exclude<StatementCode, "OK" | "PARSE_FAILED"> };
type Options = { gate: RequestGate; fetchImpl?: typeof fetch; sleep?: (ms: number) => Promise<void>; random?: () => number; now?: () => number;
  log?: (event: Record<string, unknown>) => void };

export function createStatementService(pool: Pool, { gate, fetchImpl = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), random = Math.random, now = Date.now,
  log = event => console.warn(JSON.stringify(event)) }: Options) {
  const notFound = new Map<string, number>(); // brief negative cache; never for network errors
  let blockedUntil = 0;
  const inflight = new Map<string, Promise<unknown>>();
  const once = <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const running = inflight.get(key); if (running) return running as Promise<T>;
    const p = work().finally(() => inflight.delete(key)); inflight.set(key, p); return p;
  };

  async function meta(contestId: number, index: string): Promise<ProblemMeta> {
    const { rows: [p] } = await pool.query(`select name, rating, coalesce(tags,'{}') as tags from cf_problems where key=$1`, [`c:${contestId}:${index}`]);
    return { contestId, index, title: p?.name ?? null, rating: p?.rating ?? null, tags: p?.tags ?? [], sourceUrl: `https://codeforces.com/problemset/problem/${contestId}/${index}` };
  }

  // One page, up to 3 attempts with exponential backoff and jitter. Every attempt waits its turn at the gate.
  async function fetchPage(url: string): Promise<Fetched> {
    let last: Fetched = { kind: "UPSTREAM_ERROR" };
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt) await sleep(1000 * 2 ** attempt + Math.floor(random() * 500));
      if (blockedUntil > now()) return { kind: "BLOCKED" };
      await gate.acquire();
      if (blockedUntil > now()) return { kind: "BLOCKED" };
      let response: Response;
      try { response = await fetchImpl(url, { headers: HEADERS, redirect: "manual", signal: AbortSignal.timeout(10_000) }); }
      catch (error) {
        const name = (error as { name?: string })?.name;
        last = { kind: name === "TimeoutError" || name === "AbortError" ? "UPSTREAM_TIMEOUT" : "UPSTREAM_ERROR" };
        log({ event: "cf_statement_fetch", url, attempt, error: name ?? "fetch_failed" });
        continue;
      }
      // A missing problem or contest is a 302 to the home page.
      if ((response.status >= 300 && response.status < 400) || response.status === 404) return { kind: "NOT_FOUND" };
      const body = await response.text();
      if (isChallengePage(response.status, response.headers, body)) {
        log({ event: "cf_statement_blocked", url, attempt, status: response.status, cfRay: response.headers.get("cf-ray"), cfMitigated: response.headers.get("cf-mitigated") });
        blockedUntil = now() + BLOCKED_TTL_MS;
        return { kind: "BLOCKED" }; // asking again would only be refused again
      }
      if (response.status === 429 || response.status >= 500) { log({ event: "cf_statement_fetch", url, attempt, status: response.status }); last = { kind: "UPSTREAM_ERROR" }; continue; }
      if (!response.ok) { log({ event: "cf_statement_fetch", url, attempt, status: response.status }); return { kind: "UPSTREAM_ERROR" }; }
      return { kind: "ok", body };
    }
    return last;
  }

  async function store(contestId: number, statements: ParsedStatement[]) {
    for (const s of statements)
      await pool.query(`insert into cf_statements(contest_id,problem_index,payload) values($1,$2,$3) on conflict do nothing`, [contestId, s.index, JSON.stringify(s)]);
  }
  async function cached(contestId: number, index: string) {
    const { rows: [row] } = await pool.query(`select payload, retrieved_at as "retrievedAt" from cf_statements where contest_id=$1 and problem_index=$2`, [contestId, index]);
    return row as { payload: ParsedStatement; retrievedAt: Date } | undefined;
  }

  // Parses a fetched page; a page without recognisable statements is PARSE_FAILED (Codeforces changed
  // its markup), never NOT_FOUND.
  function parsePage(url: string, body: string, m: ProblemMeta): ParsedStatement[] {
    try { return parseStatements(body); }
    catch (error) {
      if (!(error instanceof StatementParseError)) throw error;
      log({ event: "cf_statement_parse_failed", url, reason: error.message, bytes: body.length, hasStatement: body.includes("problem-statement") });
      throw new StatementError("PARSE_FAILED", m);
    }
  }

  async function retrieve(contestId: number, index: string, m: ProblemMeta) {
    // Contest level first: one request returns every problem of the contest and warms them all.
    const contestKey = `contest:${contestId}`;
    const contestUrl = `https://codeforces.com/contest/${contestId}/problems`;
    const contestPage = await once(contestKey, () => fetchPage(contestUrl));
    if (contestPage.kind === "ok") {
      let all: ParsedStatement[] | null = null;
      try { all = parsePage(contestUrl, contestPage.body, m); } catch { all = null; }
      if (all) { await store(contestId, all); if (all.some(s => s.index === index)) return; }
    } else if (contestPage.kind !== "NOT_FOUND") throw new StatementError(contestPage.kind, m);
    // Fall back to the single problem page (problemset-only problems, or an index the contest page lacks).
    const url = `https://codeforces.com/problemset/problem/${contestId}/${index}`;
    const page = await once(`problem:${contestId}/${index}`, () => fetchPage(url));
    if (page.kind === "NOT_FOUND") { notFound.set(`${contestId}/${index}`, now() + NOT_FOUND_TTL_MS); throw new StatementError("NOT_FOUND", m); }
    if (page.kind !== "ok") throw new StatementError(page.kind, m);
    const one = parsePage(url, page.body, m).filter(s => s.index === index);
    if (!one.length) { log({ event: "cf_statement_parse_failed", url, reason: "index missing on its own page" }); throw new StatementError("PARSE_FAILED", m); }
    await store(contestId, one);
  }

  async function captured(userId: number, contestId: number, index: string) {
    const { rows: [row] } = await pool.query(`select payload, captured_at as "retrievedAt" from cf_statement_captures where user_id=$1 and contest_id=$2 and problem_index=$3`, [userId, contestId, index]);
    const hit = row as { payload: ParsedStatement; retrievedAt: Date } | undefined;
    // Captures saved before restoreCapturedMath kept MathJax's rendered spans and lost the TeX (10^4 shown as
    // "104"). Treat them as absent so the workspace offers the helper again; the next capture replaces the row.
    if (hit && /MathJax_Preview|MJXp-/.test(JSON.stringify(hit.payload))) return undefined;
    return hit;
  }
  const shape = (hit: { payload: ParsedStatement; retrievedAt: Date }, m: ProblemMeta, contestId: number, cachedHit: boolean, source: Statement["source"]): Statement =>
    ({ ...hit.payload, contestId, title: hit.payload.title || m.title || "", rating: m.rating, tags: m.tags, sourceUrl: m.sourceUrl,
      retrievedAt: new Date(hit.retrievedAt).toISOString(), cached: cachedHit, source });

  // Order (C8): the server's own cache, then the reader's own capture, then a live fetch.
  async function get(contestId: number, index: string, userId?: number): Promise<Statement> {
    const m = await meta(contestId, index);
    let hit = await cached(contestId, index);
    let fromCache = true;
    if (!hit && userId !== undefined) {
      const mine = await captured(userId, contestId, index);
      if (mine) return shape(mine, m, contestId, true, "capture");
    }
    if (!hit) {
      const negative = notFound.get(`${contestId}/${index}`);
      if (negative && negative > now()) throw new StatementError("NOT_FOUND", m);
      await retrieve(contestId, index, m);
      hit = await cached(contestId, index);
      fromCache = false;
      if (!hit) throw new StatementError("PARSE_FAILED", m);
    }
    return shape(hit, m, contestId, fromCache, "codeforces");
  }

  // C8: a statement the student's browser read from a Codeforces page they opened. The HTML is untrusted:
  // it must come from a matching problem page, parse with the same parser as server fetches, and name the
  // same problem. Stored only for that student (D65), never in cf_statements.
  async function capture(userId: number, contestId: number, index: string, input: { url: string; html: string; extensionVersion: string }): Promise<Statement> {
    const page = capturedProblem(input.url);
    if (!page || page.contestId !== contestId || page.index !== index) throw new CaptureError("The captured page isn't this problem's Codeforces page.");
    if (input.html.length > CAPTURE_HTML_LIMIT) throw new CaptureError("The captured page is too large.");
    let parsed: ParsedStatement[];
    try { parsed = parseStatements(restoreCapturedMath(input.html)); }
    catch (error) { if (error instanceof StatementParseError) throw new CaptureError("No problem statement was found in the captured page."); throw error; }
    const one = parsed.find(s => s.index === index);
    // The statement HTML names its index but not its contest, so the title must also match the catalog's name.
    const name = (text: string) => text.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
    const m = await meta(contestId, index);
    if (!one || !one.title || !one.timeLimit || !one.memoryLimit || (m.title && name(m.title) !== name(one.title)))
      throw new CaptureError("The captured statement doesn't match this problem.");
    await pool.query(`insert into cf_statement_captures(user_id,contest_id,problem_index,payload,extension_version) values($1,$2,$3,$4,$5)
      on conflict (user_id,contest_id,problem_index) do update set payload=excluded.payload, extension_version=excluded.extension_version, captured_at=now()`,
      [userId, contestId, index, JSON.stringify(one), input.extensionVersion]);
    return get(contestId, index, userId);
  }

  // Image proxy (§2.8). Only allowlisted hosts, redirects checked against the same list, raster
  // images only (SVG can carry script), size-capped, cached permanently.
  async function image(src: string): Promise<{ contentType: string; body: Buffer } | null> {
    const start = allowedImageUrl(src);
    if (!start) return null;
    const key = start.toString();
    const { rows: [row] } = await pool.query(`select content_type as "contentType", body from cf_images where url=$1`, [key]);
    if (row) return row;
    return once(`img:${key}`, async () => {
      let url = start;
      for (let hop = 0; hop <= IMAGE_LIMITS.redirects; hop++) {
        let response: Response;
        try { response = await fetchImpl(url, { headers: { "User-Agent": HEADERS["User-Agent"], Referer: HEADERS.Referer, Accept: "image/avif,image/webp,image/png,image/jpeg,image/gif;q=0.9" }, redirect: "manual", signal: AbortSignal.timeout(IMAGE_LIMITS.timeoutMs) }); }
        catch { return null; }
        if (response.status >= 300 && response.status < 400) {
          const next = allowedImageUrl(new URL(response.headers.get("location") ?? "", url).toString());
          if (!next || !IMAGE_HOSTS.has(next.hostname)) return null;
          url = next; continue;
        }
        const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
        if (!response.ok || !/^image\/(png|jpeg|gif|webp|avif|bmp)$/.test(type)) return null;
        const declared = Number(response.headers.get("content-length"));
        if (declared > IMAGE_LIMITS.bytes) return null;
        const body = Buffer.from(await response.arrayBuffer());
        if (body.length > IMAGE_LIMITS.bytes) return null;
        await pool.query(`insert into cf_images(url,content_type,body) values($1,$2,$3) on conflict do nothing`, [key, type, body]);
        return { contentType: type, body };
      }
      return null;
    });
  }

  return { get, capture, image, meta };
}
export type StatementService = ReturnType<typeof createStatementService>;
