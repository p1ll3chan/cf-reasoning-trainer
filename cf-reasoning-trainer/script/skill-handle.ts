// `npm run skill -- eval-handle <handle>`: how well the C2 skill model predicts one Codeforces user.
//
// The user's public history is replayed oldest first, exactly as the server builds a student's skill
// (server/training/service.ts skillAttempts, without app training rows): each attempt is predicted
// before the model learns its outcome. Only attempts from `since` on are scored; by default that is the
// priors' fitting cutoff, so the priors never saw the scored attempts.
//
// Read-only: three kinds of public Codeforces API call (user.info, user.rating, user.status), no
// database, no AI.

import { createCodeforcesClient, type RequestGate } from "../server/codeforces/client";
import { problemKey, type CfRatingChange, type CfSubmission } from "../server/codeforces/types";
import { calibrated, eloProbability, predict, ratingAt, skillFor, STRETCH_BAND, toAttempts, update, newState, type Priors } from "../server/training/skill-model";
import { auc, logLoss } from "./metrics";

export type HandleAttempt = { at: number; solved: boolean; rating: number; problemRating: number; tags: readonly string[]; rated: boolean };

/** One user's attempts as the server sees them: rating from their rating history (800 before the first contest). */
export function handleAttempts(submissions: readonly CfSubmission[], changes: readonly CfRatingChange[]): HandleAttempt[] {
  const history = changes.map(c => ({ at: c.ratingUpdateTimeSeconds, rating: c.newRating }));
  const firstRated = history.length ? Math.min(...history.map(c => c.at)) : Infinity;
  const tags = new Map<string, readonly string[]>();
  const rows = submissions.flatMap(s => {
    const key = problemKey(s.problem);
    if (!key) return [];
    tags.set(key, s.problem.tags);
    const at = s.creationTimeSeconds;
    return [{ problemKey: key, verdict: s.verdict ?? "", at, rating: ratingAt(history, at), problemRating: s.problem.rating ?? null }];
  });
  return toAttempts(rows).filter(a => a.problemRating)
    .map(a => ({ at: a.at, solved: a.solved, rating: a.rating!, problemRating: a.problemRating!, tags: tags.get(a.problemKey) ?? [], rated: a.at >= firstRated }));
}

/** Deterministic PRNG for the bootstrap, so reruns print the same interval. */
function mulberry32(seed: number) {
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const round = (n: number, digits = 4) => Number.isFinite(n) ? Number(n.toFixed(digits)) : null;
function quantile(sorted: number[], q: number) { return sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))] : NaN; }

export type HandleReport = ReturnType<typeof scoreHandle>;

/** Prequential scores for one user: skill model vs the calibrated rating-only baseline, plus the stretch-band check. */
export function scoreHandle(attempts: readonly HandleAttempt[], priors: Priors, since: number, resamples = 1000) {
  const state = newState();
  const model: number[] = [], base: number[] = [], chance: number[] = [], labels: number[] = [];
  let learned = 0, unratedScored = 0;
  for (const a of [...attempts].sort((x, y) => x.at - y.at)) {
    if (a.at >= since) {
      model.push(predict(state, priors, a.rating, a.problemRating, a.tags));
      base.push(calibrated(priors, a.rating - a.problemRating));
      chance.push(eloProbability(skillFor(state, priors, a.rating, a.tags), a.problemRating));
      labels.push(a.solved ? 1 : 0);
      if (!a.rated) unratedScored++;
    } else learned++;
    update(state, priors, a.rating, a.problemRating, a.tags, a.solved);
  }
  const n = labels.length, solved = labels.reduce((s, l) => s + l, 0);
  const f = (xs: number[]) => Float64Array.from(xs), y = Uint8Array.from(labels);
  const both = n > 0 && solved > 0 && solved < n;
  const scores = {
    model: { auc: both ? auc(f(model), y) : NaN, logLoss: n ? logLoss(f(model), y) : NaN },
    baseline: { auc: both ? auc(f(base), y) : NaN, logLoss: n ? logLoss(f(base), y) : NaN },
  };
  // Bootstrap over attempts: 95% intervals for the model's AUC and for its lead over the baseline.
  const aucs: number[] = [], leads: number[] = [];
  if (both) {
    const random = mulberry32(20261224);
    for (let r = 0; r < resamples; r++) {
      const m = new Float64Array(n), b = new Float64Array(n), l = new Uint8Array(n);
      for (let i = 0; i < n; i++) { const j = Math.floor(random() * n); m[i] = model[j]; b[i] = base[j]; l[i] = labels[j]; }
      const am = auc(m, l), ab = auc(b, l);
      if (Number.isFinite(am) && Number.isFinite(ab)) { aucs.push(am); leads.push(am - ab); }
    }
    aucs.sort((p, q) => p - q); leads.sort((p, q) => p - q);
  }
  // Solve rate by the Codeforces-scale chance the planner uses to pick problems (STRETCH_BAND).
  const [low, high] = STRETCH_BAND;
  const bands = [
    { band: `below ${Math.round(low * 100)}%`, keep: (c: number) => c < low },
    { band: `${Math.round(low * 100)}-${Math.round(high * 100)}% (the planner's stretch band)`, keep: (c: number) => c >= low && c <= high },
    { band: `above ${Math.round(high * 100)}%`, keep: (c: number) => c > high },
  ].map(({ band, keep }) => {
    const idx = chance.map((c, i) => keep(c) ? i : -1).filter(i => i >= 0);
    const hits = idx.reduce((s, i) => s + labels[i], 0);
    return { band, attempts: idx.length, solveRate: idx.length ? round(hits / idx.length, 3) : null,
      meanChance: idx.length ? round(idx.reduce((s, i) => s + chance[i], 0) / idx.length, 3) : null };
  });
  return {
    since: new Date(since * 1000).toISOString().slice(0, 10),
    attempts: { learnedBefore: learned, scored: n, solveRate: n ? round(solved / n, 3) : null, scoredBeforeFirstRating: unratedScored },
    model: { auc: round(scores.model.auc), logLoss: round(scores.model.logLoss) },
    baseline: { auc: round(scores.baseline.auc), logLoss: round(scores.baseline.logLoss) },
    interval95: aucs.length ? { modelAuc: [round(quantile(aucs, 0.025)), round(quantile(aucs, 0.975))], aucLead: [round(quantile(leads, 0.025)), round(quantile(leads, 0.975))] } : null,
    beatsBaseline: both ? scores.model.auc > scores.baseline.auc && scores.model.logLoss < scores.baseline.logLoss : null,
    bands,
  };
}

export function formatReport(handle: string, r: HandleReport, priors: Priors): string {
  const lines = [
    `Skill model accuracy for ${handle}`,
    `Priors fitted before ${priors.cutoff}. Scored: attempts from ${r.since} on, each predicted before its outcome was learned.`,
    "",
    `Attempts: ${r.attempts.scored} scored (solve rate ${r.attempts.solveRate ?? "-"}), ${r.attempts.learnedBefore} earlier ones used only for learning.`,
  ];
  if (r.attempts.scoredBeforeFirstRating) lines.push(`  ${r.attempts.scoredBeforeFirstRating} scored attempts came before the first rated contest (rating taken as 800).`);
  if (r.model.auc === null) {
    lines.push("", "Not enough scored attempts to measure: AUC needs at least one solved and one unsolved attempt. Try an earlier --since.");
    return lines.join("\n");
  }
  lines.push("",
    "                      AUC (higher is better)   log loss (lower is better)",
    `  Skill model         ${String(r.model.auc).padEnd(25)}${r.model.logLoss}`,
    `  Rating-only         ${String(r.baseline.auc).padEnd(25)}${r.baseline.logLoss}`,
    "");
  if (r.interval95) lines.push(`95% interval (bootstrap): model AUC ${r.interval95.modelAuc[0]} to ${r.interval95.modelAuc[1]}; lead over rating-only ${r.interval95.aucLead[0]} to ${r.interval95.aucLead[1]}.`);
  lines.push(r.beatsBaseline ? "The skill model beats the rating-only baseline on both scores for this user." : "The skill model does not beat the rating-only baseline on both scores for this user.");
  if (r.attempts.scored < 200) lines.push(`Only ${r.attempts.scored} attempts were scored, so these numbers are rough.`);
  lines.push("", "Solve rate by the chance the planner sees (Codeforces scale, before the attempt):");
  for (const b of r.bands) lines.push(`  ${b.band.padEnd(42)} ${String(b.attempts).padStart(5)} attempts  solved ${b.solveRate ?? "-"}  (mean chance ${b.meanChance ?? "-"})`);
  lines.push("", "These are problems the user chose to submit to, so solve rates run high (about 92% in the public data). The model predicts P(solve | submitted), not P(solve | assigned).");
  return lines.join("\n");
}

/** One request every 2.2 s, the official limit with a margin; in memory because this runs alone. */
export function localGate(): RequestGate {
  let next = 0;
  return {
    async acquire() { const wait = Math.max(0, next - Date.now()); next = Math.max(next, Date.now()) + 2200; if (wait) await new Promise(r => setTimeout(r, wait)); },
    async defer(ms) { next = Math.max(next, Date.now() + Math.min(60_000, ms)); },
  };
}

export async function fetchHandle(handle: string, log = console.error) {
  const cf = createCodeforcesClient({ gate: localGate() });
  const [user] = await cf.user(handle);
  const changes = await cf.ratings(user.handle);
  const submissions: CfSubmission[] = [];
  for (let from = 1; ; from += 1000) {
    const page = await cf.submissions(user.handle, from, 1000);
    submissions.push(...page);
    log(`fetched ${submissions.length} submissions`);
    if (page.length < 1000) break;
  }
  return { handle: user.handle, changes, submissions };
}
