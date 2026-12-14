import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { eloProbability, toAttempts, type Submission } from "../server/training/skill-model";

const usage = `skill: offline work for the C2 skill model

Usage:
  npm run skill -- spike [--zip data/denkcf/users.zip] [--cutoff 2024-01-01] [--out data/spike.json]

spike (task T0) streams the public dataset denkCF/UsersCodeforcesSubmissionsEnd2024
(CC BY 4.0, anonymized handles) one user at a time and reports:
  - how many task ids parse into a contest id and index;
  - how many attempts match a Codeforces problemset problem with tags;
  - log loss and AUC of a constant rate and of rating-only Elo on held-out attempts
    (attempts after the cutoff, and a user-disjoint 20% holdout).
The tag catalog is one public problemset.problems call, cached in data/cf-problemset.json.
Spends money: no. Network: one Codeforces API call when the cache is missing.`;

const args = process.argv.slice(2);
if (!args.length || args.includes("--help") || args.includes("-h")) { console.log(usage); process.exit(args.length ? 0 : 1); }
const value = (flag: string, fallback: string) => { const i = args.indexOf(flag); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };

export const TASK_ID = /^(\d+)([A-Z][0-9]?)$/;
export function parseTaskId(id: string): string | null {
  const match = TASK_ID.exec(id);
  return match ? `c:${Number(match[1])}:${match[2]}` : null;
}
/** Deterministic user-disjoint holdout: about 20% of handles. */
export function inUserHoldout(handle: string) { return createHash("sha256").update(handle).digest()[0] % 5 === 0; }

type Tags = Map<string, string[]>;
async function loadTags(path: string): Promise<Tags> {
  if (!existsSync(path)) {
    const response = await fetch("https://codeforces.com/api/problemset.problems", { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`Codeforces API ${response.status}`);
    await writeFile(path, await response.text());
  }
  const body = JSON.parse(await readFile(path, "utf8")) as { status: string; result: { problems: Array<{ contestId?: number; index: string; tags?: string[] }> } };
  if (body.status !== "OK") throw new Error("Codeforces API status not OK");
  return new Map(body.result.problems.filter(p => p.contestId).map(p => [`c:${p.contestId}:${p.index}`, (p.tags ?? []).filter(t => t !== "*special")]));
}

/** AUC by rank (ties averaged). */
export function auc(scores: Float64Array, labels: Uint8Array): number {
  const order = Array.from(scores.keys()).sort((a, b) => scores[a] - scores[b]);
  let positives = 0, rankSum = 0;
  for (let i = 0; i < order.length;) {
    let j = i; while (j + 1 < order.length && scores[order[j + 1]] === scores[order[i]]) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (labels[order[k]]) { positives++; rankSum += rank; }
    i = j + 1;
  }
  const negatives = order.length - positives;
  return positives && negatives ? (rankSum - positives * (positives + 1) / 2) / (positives * negatives) : NaN;
}
export function logLoss(scores: Float64Array, labels: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < scores.length; i++) { const p = Math.min(1 - 1e-9, Math.max(1e-9, scores[i])); sum -= labels[i] ? Math.log(p) : Math.log(1 - p); }
  return sum / scores.length;
}

/** Two-parameter logistic regression P = σ(a + b·gap/100), fitted by Newton's method. */
export function fitLogistic(gaps: Float64Array, labels: Uint8Array) {
  let a = 0, b = 0;
  for (let iter = 0; iter < 25; iter++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    for (let i = 0; i < gaps.length; i++) {
      const x = gaps[i] / 100, p = 1 / (1 + Math.exp(-(a + b * x))), w = p * (1 - p), r = labels[i] - p;
      ga += r; gb += r * x; haa += w; hab += w * x; hbb += w * x * x;
    }
    const det = haa * hbb - hab * hab;
    if (!det) break;
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    a += da; b += db;
    if (Math.abs(da) + Math.abs(db) < 1e-9) break;
  }
  return { a, b };
}

class Grow { scores = new Float64Array(1 << 20); labels = new Uint8Array(1 << 20); length = 0;
  push(score: number, label: boolean) {
    if (this.length === this.scores.length) {
      const s = new Float64Array(this.length * 2); s.set(this.scores); this.scores = s;
      const l = new Uint8Array(this.length * 2); l.set(this.labels); this.labels = l;
    }
    this.scores[this.length] = score; this.labels[this.length++] = label ? 1 : 0;
  }
  view() { return { scores: this.scores.subarray(0, this.length), labels: this.labels.subarray(0, this.length) }; }
}

async function spike() {
  const zip = value("--zip", "data/denkcf/users.zip");
  const cutoff = Date.parse(`${value("--cutoff", "2024-01-01")}T00:00:00Z`) / 1000;
  const out = value("--out", "data/spike.json");
  const tags = await loadTags("data/cf-problemset.json");
  const counts = { rows: 0, idParsed: 0, users: 0, usersRatingVaries: 0, attempts: 0, attemptsInCatalog: 0, attemptsTagged: 0,
    droppedNoRating: 0, droppedNoProblemRating: 0, trainAttempts: 0, trainSolved: 0, testTime: 0, testUser: 0 };
  const unparsed = new Map<string, number>();
  const timeSet = { constant: new Grow(), elo: new Grow(), calibrated: new Grow() }, userSet = { constant: new Grow(), elo: new Grow(), calibrated: new Grow() };
  // Pairs are [rating - problem rating, solved].
  const pendingTime: Array<[number, boolean]> = [], pendingUser: Array<[number, boolean]> = [];
  const train = new Grow();

  let current = "", rows: Submission[] = [], ratings = new Set<number>();
  const flush = () => {
    if (!current) return;
    counts.users++; if (ratings.size > 1) counts.usersRatingVaries++;
    const holdout = inUserHoldout(current);
    for (const attempt of toAttempts(rows)) {
      counts.attempts++;
      const tagList = tags.get(attempt.problemKey);
      if (tagList) { counts.attemptsInCatalog++; if (tagList.length) counts.attemptsTagged++; }
      if (!attempt.rating) { counts.droppedNoRating++; continue; }
      if (!attempt.problemRating) { counts.droppedNoProblemRating++; continue; }
      const gap = attempt.rating - attempt.problemRating;
      if (holdout) pendingUser.push([gap, attempt.solved]);
      else if (attempt.at >= cutoff) pendingTime.push([gap, attempt.solved]);
      else { counts.trainAttempts++; if (attempt.solved) counts.trainSolved++; train.push(gap, attempt.solved); }
    }
    // Constant-rate scores need the train rate, so keep held-out pairs until the end.
    rows = []; ratings = new Set();
  };

  const child = spawn("unzip", ["-p", zip], { stdio: ["ignore", "pipe", "inherit"] });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let header = true;
  for await (const line of lines) {
    if (header) { header = false; if (line !== "handle,rating_at_submission,problem_rating,id_of_submission_task,verdict,time") throw new Error(`Unexpected header: ${line}`); continue; }
    const [handle, rating, problemRating, taskId, verdict, time] = line.split(",");
    counts.rows++;
    if (handle !== current) { flush(); current = handle; }
    const key = parseTaskId(taskId);
    if (!key) { unparsed.set(taskId.replace(/\d+/g, "#"), (unparsed.get(taskId.replace(/\d+/g, "#")) ?? 0) + 1); continue; }
    counts.idParsed++;
    const r = rating ? Number(rating) : NaN;
    if (Number.isFinite(r)) ratings.add(r);
    rows.push({ problemKey: key, verdict, at: Number(time), rating: Number.isFinite(r) && r > 0 ? r : null,
      problemRating: problemRating ? Number(problemRating) : null });
  }
  flush();
  const exit: number = await new Promise(resolve => child.on("close", resolve));
  if (exit !== 0) throw new Error(`unzip exited ${exit}`);

  const base = counts.trainSolved / counts.trainAttempts;
  const fit = fitLogistic(train.view().scores, train.view().labels);
  const calibrated = (gap: number) => 1 / (1 + Math.exp(-(fit.a + fit.b * gap / 100)));
  for (const [set, pairs] of [[timeSet, pendingTime], [userSet, pendingUser]] as const)
    for (const [gap, solved] of pairs) { set.elo.push(eloProbability(gap, 0), solved); set.constant.push(base, solved); set.calibrated.push(calibrated(gap), solved); }
  const buckets = new Map<number, [number, number]>();
  const { scores: gaps, labels: wins } = train.view();
  for (let i = 0; i < gaps.length; i++) { const k = Math.max(-1000, Math.min(1000, Math.round(gaps[i] / 100) * 100)); const b = buckets.get(k) ?? [0, 0]; b[0]++; b[1] += wins[i]; buckets.set(k, b); }
  counts.testTime = pendingTime.length; counts.testUser = pendingUser.length;
  const metric = (g: Grow) => { const { scores, labels } = g.view(); return { logLoss: +logLoss(scores, labels).toFixed(4), auc: +auc(scores, labels).toFixed(4) }; };
  const solveRate = (pairs: ReadonlyArray<readonly [number, boolean]>) => +(pairs.filter(([, s]) => s).length / pairs.length).toFixed(4);
  const result = {
    dataset: "denkCF/UsersCodeforcesSubmissionsEnd2024@94ac693b96ef3ad0e1e0070a38e0c97b98d92738",
    cutoff: value("--cutoff", "2024-01-01"), counts,
    rates: { idParse: +(counts.idParsed / counts.rows).toFixed(4), catalogMatch: +(counts.attemptsInCatalog / counts.attempts).toFixed(4),
      tagMatch: +(counts.attemptsTagged / counts.attempts).toFixed(4), trainSolveRate: +base.toFixed(4) },
    topUnparsedShapes: [...unparsed.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8),
    calibratedFit: { a: +fit.a.toFixed(4), bPer100: +fit.b.toFixed(4) },
    trainSolveRateByGap: [...buckets.entries()].sort((x, y) => x[0] - y[0]).map(([gap, [n, s]]) => ({ gap, attempts: n, solveRate: +(s / n).toFixed(3) })),
    heldOutByTime: { solveRate: solveRate(pendingTime), constant: metric(timeSet.constant), ratingElo: metric(timeSet.elo), ratingCalibrated: metric(timeSet.calibrated) },
    heldOutByUser: { solveRate: solveRate(pendingUser), constant: metric(userSet.constant), ratingElo: metric(userSet.elo), ratingCalibrated: metric(userSet.calibrated) },
  };
  await writeFile(out, JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result, null, 2));
}

if (args[0] === "spike") await spike();
else { console.error(usage); process.exit(1); }
