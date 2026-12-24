// Submission histories for the T2 growth model (docs/TARGET_TRACK_RESEARCH.md, M2).
//
// The sample is drawn from the full contest lists (rating-history.ts), so people who quit or got
// stuck can be picked too. The lists hold only salted hashes, so the handles are looked up again
// from a small set of contests, kept in memory for this run, and never written to disk.
import { createHash, createHmac } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { problemKey } from "../server/codeforces/types";
import { call } from "./rating-history";
import type { History } from "./target-fit";

const DAY = 86_400;
/** Study window and who counts, fixed before any practice data was fetched (docs/GROWTH_MODEL_EVAL.md). */
export const STUDY = { from: Date.UTC(2023, 0, 1) / 1000, stepDays: 90, exposureDays: 90, outcomeDays: 90, minContests: 6, activeDays: 180, minRating: 800, maxRating: 1900 };

/** Snapshot times at which this user was active, past the newcomer rating boost, and in the rating range. */
export function eligibleTimes(h: Pick<History, "points" | "contestsBefore">, end: number): number[] {
  const out: number[] = [];
  let i = 0;
  for (let t = STUDY.from; t + (STUDY.exposureDays + STUDY.outcomeDays) * DAY <= end; t += STUDY.stepDays * DAY) {
    while (i < h.points.length && h.points[i].at <= t) i++;
    const last = h.points[i - 1];
    if (last && t - last.at <= STUDY.activeDays * DAY && h.contestsBefore + i >= STUDY.minContests && last.rating >= STUDY.minRating && last.rating < STUDY.maxRating) out.push(t);
  }
  return out;
}

/** True when a rated contest falls in the outcome period, so a rating change can be measured. */
export const measured = (h: Pick<History, "points">, t: number) =>
  h.points.some(p => p.at > t + STUDY.exposureDays * DAY && p.at <= t + (STUDY.exposureDays + STUDY.outcomeDays) * DAY);

/** A stable random order that is independent of the hash's first byte, which marks the holdout. */
const order = (id: string) => createHash("sha256").update(`t2:${id}`).digest("hex");
/** Two random strata: 75% with a measurable change at some snapshot, 25% who stopped competing.
 *  `weight` is how many eligible users each picked one stands for. */
export function pickUsers(users: readonly History[], count: number, end: number): { id: string; weight: number }[] {
  const strata: [string, string][][] = [[], []];
  for (const h of users) {
    const times = eligibleTimes(h, end);
    if (times.length) strata[times.some(t => measured(h, t)) ? 0 : 1].push([order(h.id), h.id]);
  }
  const sizes = [Math.round(count * 0.75), count - Math.round(count * 0.75)];
  return strata.flatMap((all, k) => {
    const picked = all.sort((a, b) => a[0] < b[0] ? -1 : 1).slice(0, sizes[k]);
    return picked.map(x => ({ id: x[1], weight: all.length / picked.length }));
  }).sort((a, b) => order(a.id) < order(b.id) ? -1 : 1);
}

/** Few contests that together contain every wanted user (greedy set cover). */
export function coverContests(members: ReadonlyMap<number, readonly string[]>, wanted: readonly string[]): number[] {
  const left = new Set(wanted), out: number[] = [];
  while (left.size) {
    let best = 0, id = 0;
    for (const [contest, ids] of members) { let n = 0; for (const u of ids) if (left.has(u)) n++; if (n > best) { best = n; id = contest; } }
    if (!best) break;
    out.push(id); for (const u of members.get(id)!) left.delete(u);
  }
  return out;
}

type Submission = { creationTimeSeconds: number; verdict?: string; author: { participantType: string }; problem: { contestId?: number; problemsetName?: string; index: string; rating?: number } };
/** time, problem key, problem rating, participant type, verdict: nothing that names the user. */
export function submissionLine(s: Submission): string | null {
  const key = problemKey(s.problem);
  return key && `${s.creationTimeSeconds},${key},${s.problem.rating ?? ""},${s.author.participantType},${s.verdict ?? ""}`;
}

const PAGE = 5000;
export async function fetchPractice(ratingDir: string, dir: string, users: readonly History[], count: number, end: number, log = console.error) {
  await mkdir(dir, { recursive: true });
  const salt = await readFile(path.join(ratingDir, "salt"), "utf8");
  const wanted = pickUsers(users, count, end).map(u => u.id), todo = new Set(wanted.filter(id => !existsSync(path.join(dir, `${id}.csv.gz`))));
  log(`${wanted.length} users in the sample, ${todo.size} still to fetch`);
  if (!todo.size) return;
  const members = new Map<number, string[]>();
  for (const file of (await readdir(ratingDir)).filter(f => f.endsWith(".csv.gz"))) {
    const text = gunzipSync(await readFile(path.join(ratingDir, file))).toString("latin1");
    const ids = text ? text.split("\n").map(l => l.slice(0, 16)).filter(id => todo.has(id)) : [];
    if (ids.length) members.set(parseInt(file), ids);
  }
  const contests = coverContests(members, [...todo]), handles = new Map<string, string>();
  log(`looking up handles in ${contests.length} contests`);
  for (const id of contests) {
    const changes = await call<{ handle: string }[]>(`contest.ratingChanges?contestId=${id}`);
    if (changes === "unavailable") continue;
    for (const { handle } of changes) {
      const hash = createHmac("sha256", salt).update(handle.toLowerCase()).digest("hex").slice(0, 16);
      if (todo.has(hash)) handles.set(hash, handle);
    }
  }
  let done = 0, rows = 0, missing = 0; const started = Date.now();
  for (const id of wanted) {
    const handle = handles.get(id);
    if (!todo.has(id)) continue;
    const lines: string[] = [];
    let gone = !handle;
    for (let from = 1; handle; from += PAGE) {
      const page = await call<Submission[]>(`user.status?handle=${encodeURIComponent(handle)}&from=${from}&count=${PAGE}`);
      if (page === "unavailable") { gone = true; break; }
      for (const s of page) { const line = submissionLine(s); if (line) lines.push(line); }
      // Newest first: stop once past the earliest practice the study looks at.
      if (page.length < PAGE || page.at(-1)!.creationTimeSeconds < STUDY.from - STUDY.exposureDays * DAY) break;
    }
    if (gone) missing++;
    const file = path.join(dir, `${id}.csv.gz`);
    await writeFile(`${file}.part`, gzipSync(gone ? "missing" : lines.join("\n")));
    await rename(`${file}.part`, file);
    done++; rows += lines.length;
    if (done % 50 === 0 || done === todo.size) log(`${done}/${todo.size} users, ${rows} submissions, ${missing} missing, ${((Date.now() - started) / done / 1000).toFixed(1)} s per user`);
  }
}
