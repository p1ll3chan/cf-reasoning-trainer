// Full contest rating lists for the T1 time-to-target model (docs/TARGET_TRACK_RESEARCH.md, M1).
//
// contest.ratingChanges lists every rated participant, including people who later quit, so the
// histories have no survivorship bias (unlike the denkCF dataset). Handles are never stored:
// each becomes an HMAC under a random salt kept beside the data in data/ (gitignored).
import { createHmac, randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";

const API = "https://codeforces.com/api/";
const GAP_MS = 2200;
export const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
type Change = { handle: string; ratingUpdateTimeSeconds: number; oldRating: number; newRating: number };

let next = 0;
/** One call per 2.2 s with retries; "unavailable" when Codeforces says the contest has no rating changes. */
export async function call<T>(query: string): Promise<T | "unavailable"> {
  for (let attempt = 0; ; attempt++) {
    await pause(Math.max(0, next - Date.now()));
    next = Date.now() + GAP_MS;
    let problem: string;
    try {
      const response = await fetch(API + query, { signal: AbortSignal.timeout(90_000) });
      const text = await response.text();
      const body = text.startsWith("{") ? JSON.parse(text) as { status: string; comment?: string; result?: T } : null;
      if (body?.status === "OK") return body.result!;
      if (/rating changes are unavailable|not found/i.test(body?.comment ?? "")) return "unavailable";
      problem = body?.comment ?? `HTTP ${response.status}`;
    } catch (error) { problem = (error as Error).message; }
    if (attempt >= 5) throw new Error(`${query}: ${problem}`);
    await pause(5000 * (attempt + 1));
  }
}

/** Download every finished contest that started in [from, to); finished files are skipped, so it can resume. */
export async function fetchRatings(dir: string, from: number, to: number, log = console.error) {
  await mkdir(dir, { recursive: true });
  const saltPath = path.join(dir, "salt");
  if (!existsSync(saltPath)) await writeFile(saltPath, randomBytes(32).toString("hex"), { mode: 0o600 });
  const salt = await readFile(saltPath, "utf8");
  const list = await call<{ id: number; phase: string; startTimeSeconds?: number }[]>("contest.list?gym=false");
  if (list === "unavailable") throw new Error("contest.list is unavailable");
  const contests = list.filter(c => c.phase === "FINISHED" && c.startTimeSeconds && c.startTimeSeconds >= from && c.startTimeSeconds < to)
    .sort((a, b) => a.startTimeSeconds! - b.startTimeSeconds!);
  let done = 0, rated = 0, rows = 0;
  for (const contest of contests) {
    done++;
    const file = path.join(dir, `${contest.id}.csv.gz`);
    if (existsSync(file)) continue;
    const changes = await call<Change[]>(`contest.ratingChanges?contestId=${contest.id}`);
    const lines = changes === "unavailable" ? [] : changes.map(c =>
      `${createHmac("sha256", salt).update(c.handle.toLowerCase()).digest("hex").slice(0, 16)},${c.ratingUpdateTimeSeconds},${c.oldRating},${c.newRating}`);
    if (lines.length) { rated++; rows += lines.length; }
    await writeFile(`${file}.part`, gzipSync(lines.join("\n")));
    await rename(`${file}.part`, file);
    if (done % 25 === 0) log(`${done}/${contests.length} contests, ${rated} rated, ${rows} rows`);
  }
  log(`done: ${contests.length} contests, ${rated} newly fetched rated, ${rows} rows`);
}
