import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import { calibrated, newState, parsePriors, predict, update, toAttempts, type Priors, type Submission } from "../server/training/skill-model";

const usage = `skill: offline work for the C2 skill model (docs/CLUB_PLATFORM_PLAN.md R5, R6, R15, D35)

Usage:
  npm run skill -- spike [--cutoff 2024-01-01]
  npm run skill -- fit   [--cutoff 2024-01-01] [--priors server/training/skill-priors.json]
  npm run skill -- eval  [--cutoff 2024-01-01] [--priors server/training/skill-priors.json] [--report docs/SKILL_MODEL_EVAL.md]
  npm run skill -- eval-handle <handle> [--since 2024-01-01] [--priors server/training/skill-priors.json] [--json]
  Common: [--zip data/denkcf/users.zip] [--catalog data/cf-problemset.json]

Data: denkCF/UsersCodeforcesSubmissionsEnd2024 (CC BY 4.0, anonymized handles), downloaded by
hand into data/ (gitignored), read as a stream one user at a time.
Splits: about 20% of handles are a user-disjoint holdout; the other users' attempts before the
cutoff are the train set, and their attempts from the cutoff on are the time-split test set.
spike  coverage, task-id parse rate, tag match rate and the baselines (task T0).
fit    calibration, tag priors and learning rates, from train attempts only; writes the priors.
eval   prequential predictions on both test sets: constant rate, calibrated rating-only
       baseline and the skill model; writes the report. The gate (D35): the skill model beats
       the calibrated baseline on log loss and AUC on both test sets.
eval-handle  the same scores for one Codeforces user, from their public history (no dataset
       needed). Attempts before --since (default: the priors' cutoff) are learned from but not
       scored. Also prints the solve rate inside the planner's stretch band.
Spends money: no. Network: one public Codeforces API call when the catalog cache is missing;
eval-handle makes a few public calls (user.info, user.rating, user.status), one per 2.2 s.`;

export const DATASET = "denkCF/UsersCodeforcesSubmissionsEnd2024@94ac693b96ef3ad0e1e0070a38e0c97b98d92738";
const HEADER = "handle,rating_at_submission,problem_rating,id_of_submission_task,verdict,time";

export const TASK_ID = /^(\d+)([A-Z][0-9]?)$/;
export function parseTaskId(id: string): string | null {
  const match = TASK_ID.exec(id);
  return match ? `c:${Number(match[1])}:${match[2]}` : null;
}
/** Deterministic user-disjoint holdout: about 20% of handles. */
export function inUserHoldout(handle: string) { return createHash("sha256").update(handle).digest()[0] % 5 === 0; }

export { auc, logLoss } from "./metrics";
import { auc, logLoss } from "./metrics";
/** Two-parameter logistic regression P = σ(a + b·gap/100), fitted by Newton's method. */
export function fitLogistic(gaps: ArrayLike<number>, labels: ArrayLike<number>, length = gaps.length) {
  let a = 0, b = 0;
  for (let iter = 0; iter < 25; iter++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    for (let i = 0; i < length; i++) {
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

class Floats { data = new Float64Array(1 << 16); labels = new Uint8Array(1 << 16); length = 0;
  push(score: number, label: boolean) {
    if (this.length === this.data.length) {
      const d = new Float64Array(this.length * 2); d.set(this.data); this.data = d;
      const l = new Uint8Array(this.length * 2); l.set(this.labels); this.labels = l;
    }
    this.data[this.length] = score; this.labels[this.length++] = label ? 1 : 0;
  }
  view() { return { scores: this.data.subarray(0, this.length), labels: this.labels.subarray(0, this.length) }; }
}

/** Attempts in compact columns, grouped by user, oldest first within a user. */
export type Data = {
  userStart: Int32Array; userHoldout: Uint8Array; users: number; length: number;
  at: Int32Array; rating: Int16Array; problemRating: Int16Array; solved: Uint8Array; problem: Int32Array;
  problemTags: string[][]; counts: Record<string, number>;
};

async function loadCatalog(path: string) {
  if (!existsSync(path)) {
    const response = await fetch("https://codeforces.com/api/problemset.problems", { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`Codeforces API ${response.status}`);
    await writeFile(path, await response.text());
  }
  const body = JSON.parse(await readFile(path, "utf8")) as { status: string; result: { problems: Array<{ contestId?: number; index: string; tags?: string[] }> } };
  if (body.status !== "OK") throw new Error("Codeforces API status not OK");
  const index = new Map<string, number>(), problemTags: string[][] = [];
  for (const p of body.result.problems) {
    if (!p.contestId) continue;
    index.set(`c:${p.contestId}:${p.index}`, problemTags.length);
    problemTags.push((p.tags ?? []).filter(t => t !== "*special"));
  }
  return { index, problemTags };
}

export async function load(zip: string, catalogPath: string): Promise<Data> {
  const { index, problemTags } = await loadCatalog(catalogPath);
  const cap = 8_000_000;
  const data = { at: new Int32Array(cap), rating: new Int16Array(cap), problemRating: new Int16Array(cap), solved: new Uint8Array(cap), problem: new Int32Array(cap) };
  const userStart: number[] = [], userHoldout: number[] = [];
  const counts = { rows: 0, idParsed: 0, users: 0, attempts: 0, attemptsInCatalog: 0, attemptsTagged: 0, droppedNoRating: 0, droppedNoProblemRating: 0 };
  let length = 0, current = "", rows: Submission[] = [];
  const ensure = () => {
    if (length < data.at.length) return;
    for (const key of Object.keys(data) as (keyof typeof data)[]) {
      const old = data[key]; const grown = new (old.constructor as Int32ArrayConstructor)(old.length * 2); grown.set(old as Int32Array);
      (data as Record<string, unknown>)[key] = grown;
    }
  };
  const flush = () => {
    if (!current) return;
    counts.users++; userStart.push(length); userHoldout.push(inUserHoldout(current) ? 1 : 0);
    for (const attempt of toAttempts(rows)) {
      counts.attempts++;
      const problem = index.get(attempt.problemKey) ?? -1;
      if (problem >= 0) { counts.attemptsInCatalog++; if (problemTags[problem].length) counts.attemptsTagged++; }
      if (!attempt.rating) { counts.droppedNoRating++; continue; }
      if (!attempt.problemRating) { counts.droppedNoProblemRating++; continue; }
      ensure();
      data.at[length] = attempt.at; data.rating[length] = Math.round(attempt.rating); data.problemRating[length] = attempt.problemRating;
      data.solved[length] = attempt.solved ? 1 : 0; data.problem[length] = problem; length++;
    }
    rows = [];
  };
  const child = spawn("unzip", ["-p", zip], { stdio: ["ignore", "pipe", "inherit"] });
  let header = true;
  for await (const line of createInterface({ input: child.stdout, crlfDelay: Infinity })) {
    if (header) { header = false; if (line !== HEADER) throw new Error(`Unexpected header: ${line}`); continue; }
    const [handle, rating, problemRating, taskId, verdict, time] = line.split(",");
    counts.rows++;
    if (handle !== current) { flush(); current = handle; }
    const key = parseTaskId(taskId);
    if (!key) continue;
    counts.idParsed++;
    const r = rating ? Number(rating) : NaN;
    rows.push({ problemKey: key, verdict, at: Number(time), rating: Number.isFinite(r) && r > 0 ? r : null, problemRating: problemRating ? Number(problemRating) : null });
  }
  flush();
  const exit: number = await new Promise(resolve => child.on("close", resolve));
  if (exit !== 0) throw new Error(`unzip exited ${exit}`);
  userStart.push(length);
  return { userStart: Int32Array.from(userStart), userHoldout: Uint8Array.from(userHoldout), users: counts.users, length, ...data, problemTags, counts };
}

const EMPTY: string[] = [];
const tagsOf = (d: Data, i: number) => d.problem[i] >= 0 ? d.problemTags[d.problem[i]] : EMPTY;
const isTrain = (d: Data, u: number, i: number, cutoff: number) => !d.userHoldout[u] && d.at[i] < cutoff;

/** Fit priors from train attempts only (R15). */
export function fit(d: Data, cutoff: number, cutoffLabel: string, log = console.error): Priors {
  const gaps = new Float64Array(d.length), labels = new Uint8Array(d.length);
  let n = 0;
  for (let u = 0; u < d.users; u++) for (let i = d.userStart[u]; i < d.userStart[u + 1]; i++)
    if (isTrain(d, u, i, cutoff)) { gaps[n] = d.rating[i] - d.problemRating[i]; labels[n++] = d.solved[i]; }
  const { a, b } = fitLogistic(gaps, labels, n);
  log(`calibration a=${a.toFixed(4)} b=${b.toFixed(4)} from ${n} train attempts`);
  const bucketSize = 200;
  const priors: Priors = { version: 1, dataset: DATASET, cutoff: cutoffLabel, a, b, residualRate: 0, tagRate: 0, shrink: 1, bucketSize, tags: {} };
  // Tag priors: two Newton-style passes per (tag, bucket), shrunk by evidence, clipped to ±300 points.
  for (let pass = 0; pass < 2; pass++) {
    const stats = new Map<string, { gradient: number; curvature: number; n: number }>();
    for (let u = 0; u < d.users; u++) for (let i = d.userStart[u]; i < d.userStart[u + 1]; i++) {
      if (!isTrain(d, u, i, cutoff)) continue;
      const tags = tagsOf(d, i); if (!tags.length) continue;
      const p = predict(newState(), priors, d.rating[i], d.problemRating[i], tags);
      const bucket = Math.floor(d.rating[i] / bucketSize) * bucketSize;
      for (const tag of tags) {
        const key = `${tag}\u0000${bucket}`, s = stats.get(key) ?? { gradient: 0, curvature: 0, n: 0 };
        s.gradient += (d.solved[i] - p) / tags.length; s.curvature += p * (1 - p) * (b / 100) / tags.length; s.n++;
        stats.set(key, s);
      }
    }
    for (const [key, s] of stats) {
      if (s.n < 200 || !s.curvature) continue;
      const [tag, bucket] = key.split("\u0000");
      const current = priors.tags[tag]?.[bucket] ?? 0;
      const next = Math.max(-300, Math.min(300, current + s.gradient / s.curvature * s.n / (s.n + 2000)));
      (priors.tags[tag] ??= {})[bucket] = Math.round(next * 10) / 10;
    }
    log(`tag priors pass ${pass + 1}: ${Object.values(priors.tags).reduce((sum, t) => sum + Object.keys(t).length, 0)} (tag, bucket) cells`);
  }
  // Learning rates by prequential log loss on train attempts of a 20% sample of train users.
  let best = { loss: Infinity, residualRate: 0, tagRate: 0, shrink: 1 };
  for (const residualRate of [0, 10, 20, 40, 80, 160, 320]) for (const tagRate of [0, 20, 40, 80, 160, 320, 640]) for (const shrink of [1, 2, 5, 10]) {
    if (tagRate === 0 && shrink !== 1) continue;
    const trial: Priors = { ...priors, residualRate, tagRate, shrink };
    let loss = 0, count = 0;
    for (let u = 0; u < d.users; u++) {
      if (d.userHoldout[u] || u % 5 !== 1) continue;
      const state = newState();
      for (let i = d.userStart[u]; i < d.userStart[u + 1] && d.at[i] < cutoff; i++) {
        const tags = tagsOf(d, i), p = Math.min(1 - 1e-9, Math.max(1e-9, predict(state, trial, d.rating[i], d.problemRating[i], tags)));
        loss -= d.solved[i] ? Math.log(p) : Math.log(1 - p); count++;
        update(state, trial, d.rating[i], d.problemRating[i], tags, d.solved[i] === 1);
      }
    }
    if (loss / count < best.loss) best = { loss: loss / count, residualRate, tagRate, shrink };
  }
  log(`learning rates residual=${best.residualRate} tag=${best.tagRate} shrink=${best.shrink} (train log loss ${best.loss.toFixed(4)})`);
  return { ...priors, residualRate: best.residualRate, tagRate: best.tagRate, shrink: best.shrink, a: Math.round(a * 1e4) / 1e4, b: Math.round(b * 1e4) / 1e4 };
}

export type Metrics = { logLoss: number; auc: number };
export type Evaluation = { attempts: number; solveRate: number; constant: Metrics; baseline: Metrics; skill: Metrics; beats: boolean };
/** Prequential predictions: every attempt is predicted from the student's earlier attempts only. */
export function evaluate(d: Data, priors: Priors, cutoff: number) {
  let trainSolved = 0, trainCount = 0;
  for (let u = 0; u < d.users; u++) for (let i = d.userStart[u]; i < d.userStart[u + 1]; i++) if (isTrain(d, u, i, cutoff)) { trainCount++; trainSolved += d.solved[i]; }
  const base = trainSolved / trainCount;
  const sets = { time: { baseline: new Floats(), skill: new Floats() }, user: { baseline: new Floats(), skill: new Floats() } };
  for (let u = 0; u < d.users; u++) {
    const state = newState();
    for (let i = d.userStart[u]; i < d.userStart[u + 1]; i++) {
      const tags = tagsOf(d, i), solved = d.solved[i] === 1;
      const set = d.userHoldout[u] ? sets.user : d.at[i] >= cutoff ? sets.time : null;
      if (set) {
        set.baseline.push(calibrated(priors, d.rating[i] - d.problemRating[i]), solved);
        set.skill.push(predict(state, priors, d.rating[i], d.problemRating[i], tags), solved);
      }
      update(state, priors, d.rating[i], d.problemRating[i], tags, solved);
    }
  }
  const metric = (scores: Float64Array, labels: Uint8Array): Metrics => ({ logLoss: +logLoss(scores, labels).toFixed(4), auc: +auc(scores, labels).toFixed(4) });
  const summarize = (s: { baseline: Floats; skill: Floats }): Evaluation => {
    const b = s.baseline.view(), k = s.skill.view();
    const constant = metric(new Float64Array(b.scores.length).fill(base), b.labels);
    const baseline = metric(b.scores, b.labels), skill = metric(k.scores, k.labels);
    const solveRate = +(b.labels.reduce((sum, v) => sum + v, 0) / b.labels.length).toFixed(4);
    return { attempts: b.scores.length, solveRate, constant, baseline, skill, beats: skill.logLoss < baseline.logLoss && skill.auc > baseline.auc };
  };
  return { trainAttempts: trainCount, trainSolveRate: +base.toFixed(4), time: summarize(sets.time), user: summarize(sets.user) };
}

export function report(d: Data, priors: Priors, result: ReturnType<typeof evaluate>, ablation?: ReturnType<typeof evaluate>): string {
  const row = (name: string, e: Evaluation) => [
    `| ${name} | ${e.attempts.toLocaleString("en-US")} | ${e.solveRate} | ${e.constant.logLoss} / ${e.constant.auc} | ${e.baseline.logLoss} / ${e.baseline.auc} | **${e.skill.logLoss} / ${e.skill.auc}** | ${e.beats ? "yes" : "no"} |`];
  const passed = result.time.beats && result.user.beats;
  const cells = Object.values(priors.tags).reduce((sum, t) => sum + Object.keys(t).length, 0);
  return `# C2 skill model evaluation

Generated by \`npm run skill -- eval\`. Dataset: \`${priors.dataset}\` (CC BY 4.0, anonymized handles). Cutoff: ${priors.cutoff}.

**Gate (D35): ${passed ? "PASSED" : "NOT MET"}.** The skill model must beat the calibrated rating-only baseline on both log loss (lower is better) and AUC (higher is better), on both test sets.

| Test set | Attempts | Solve rate | Constant (log loss / AUC) | Calibrated rating (log loss / AUC) | Skill model (log loss / AUC) | Beats baseline |
|---|---|---|---|---|---|---|
${[...row("Later attempts (time split)", result.time), ...row("Unseen users (20% holdout)", result.user)].join("\n")}

${ablation ? `Ablation (information, not a gate): the same model with tags turned off (personal residual only) scores ${ablation.time.skill.logLoss} / ${ablation.time.skill.auc} on later attempts and ${ablation.user.skill.logLoss} / ${ablation.user.skill.auc} on unseen users. The difference to the skill model is what topic tags add.

` : ""}## Model
- Skill = rating at the attempt + a per-student residual + the mean offset of the problem's tags.
- Tag offset = prior(tag, ${priors.bucketSize}-point rating bucket) + n/(n+${priors.shrink}) × learned offset.
- Calibration: P(solve | submitted) = σ(${priors.a} + ${priors.b}·gap/100).
- Learning rates: residual ${priors.residualRate}, tags ${priors.tagRate} rating points per unit error.
- Priors: ${cells} (tag, bucket) cells, in \`server/training/skill-priors.json\`.

## Data
- ${d.counts.rows.toLocaleString("en-US")} submissions from ${d.users.toLocaleString("en-US")} users.
- ${d.counts.attempts.toLocaleString("en-US")} attempts (one per student and problem).
- ${d.counts.attemptsTagged.toLocaleString("en-US")} attempts are on a tagged problem.
- Dropped for a missing rating: ${d.counts.droppedNoRating.toLocaleString("en-US")}. Dropped for a missing problem rating: ${d.counts.droppedNoProblemRating.toLocaleString("en-US")}.
- Train: ${result.trainAttempts.toLocaleString("en-US")} attempts (solve rate ${result.trainSolveRate}).
- Fitting uses train attempts only: users outside the holdout, before the cutoff.

## Limits
- **Selection bias:** the data only has problems a student chose to submit to, and those are solved about 92% of the time at any rating gap. Calibrated probabilities are therefore P(solve | submitted), not P(solve | assigned). The recommender's stretch band uses the Codeforces scale instead (D35).
- **Participant type:** the dataset has none, so contest, practice and upsolving after reading the editorial are mixed. The server does the same, so training matches serving (R13).
- **Unrated students:** a student with no rating starts from 800 on the server. The dataset drops unrated rows, so that start is not evaluated here.

## One user's accuracy

\`npm run skill -- eval-handle <handle>\` runs the same comparison for one Codeforces user, from their public history (no dataset needed).
- The history is replayed oldest first, as the server builds a student's skill. Each attempt is predicted before the model learns its outcome.
- Only attempts from \`--since\` on are scored. The default is the priors' cutoff, so the priors never saw them; earlier attempts are learned from only.
- It prints AUC and log loss for the skill model and the rating-only baseline, a 95% bootstrap interval for the AUC and for the model's lead, and the solve rate below, inside and above the planner's 40–70% stretch band. \`--json\` prints the same as JSON.
- One user has a few hundred scored attempts at most, so the interval is wide, often ±0.08 AUC. Very strong users solve almost everything they submit, which leaves little to rank.
- The same selection bias applies: these are problems the user chose to submit to.
`;
}

async function main() {
const args = process.argv.slice(2);
if (!args.length || args.includes("--help") || args.includes("-h")) { console.log(usage); process.exit(args.length ? 0 : 1); }
const value = (flag: string, fallback: string) => { const i = args.indexOf(flag); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
const cutoffLabel = value("--cutoff", "2024-01-01");
const cutoff = Date.parse(`${cutoffLabel}T00:00:00Z`) / 1000;
const zip = value("--zip", "data/denkcf/users.zip"), catalog = value("--catalog", "data/cf-problemset.json");
const priorsPath = value("--priors", "server/training/skill-priors.json");
const command = args[0];
if (command === "eval-handle") {
  const handle = args[1];
  if (!handle || handle.startsWith("--")) { console.error(usage); process.exit(1); }
  const { fetchHandle, handleAttempts, scoreHandle, formatReport } = await import("./skill-handle");
  const priors = parsePriors(JSON.parse(await readFile(priorsPath, "utf8")));
  const sinceLabel = value("--since", priors.cutoff);
  const since = Date.parse(`${sinceLabel}T00:00:00Z`) / 1000;
  if (!Number.isFinite(since)) { console.error(`--since must be a date like 2024-01-01, not ${sinceLabel}`); process.exit(1); }
  const fetched = await fetchHandle(handle);
  const result = scoreHandle(handleAttempts(fetched.submissions, fetched.changes), priors, since);
  console.log(args.includes("--json") ? JSON.stringify({ handle: fetched.handle, ...result }, null, 2) : formatReport(fetched.handle, result, priors));
  return;
}
if (!["spike", "fit", "eval"].includes(command)) { console.error(usage); process.exit(1); }
const started = Date.now();
const d = await load(zip, catalog);
console.error(`loaded ${d.length} rated attempts from ${d.users} users in ${((Date.now() - started) / 1000).toFixed(0)} s`);
if (command === "spike") {
  console.log(JSON.stringify({ counts: d.counts, rates: { idParse: +(d.counts.idParsed / d.counts.rows).toFixed(4), tagMatch: +(d.counts.attemptsTagged / d.counts.attempts).toFixed(4) },
    baselines: evaluate(d, { ...fit(d, cutoff, cutoffLabel, () => {}), residualRate: 0, tagRate: 0, tags: {} }, cutoff) }, null, 2));
} else if (command === "fit") {
  const priors = fit(d, cutoff, cutoffLabel);
  await writeFile(priorsPath, JSON.stringify(priors) + "\n");
  console.error(`wrote ${priorsPath}`);
} else {
  const priors = JSON.parse(await readFile(priorsPath, "utf8")) as Priors;
  if (priors.cutoff !== cutoffLabel) throw new Error(`Priors were fitted with cutoff ${priors.cutoff}, not ${cutoffLabel}`);
  const result = evaluate(d, priors, cutoff);
  const ablation = evaluate(d, { ...priors, tagRate: 0, tags: {} }, cutoff);
  const out = value("--report", "docs/SKILL_MODEL_EVAL.md");
  await writeFile(out, report(d, priors, result, ablation));
  console.log(JSON.stringify(result, null, 2));
  console.error(`wrote ${out}`);
}
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
