// Phase C2 skill model (docs/CLUB_PLATFORM_PLAN.md R11, R13, R14, D35).
//
// One attempt is one student on one problem: dated by its first counted
// submission, solved if an OK arrives within SOLVE_WINDOW_DAYS (R13).
//
// Skill for a problem, in Codeforces rating points:
//   skill = rating at the attempt + residual + mean over the problem's tags of offset(tag)
//   offset(tag) = prior(tag, rating bucket) + n/(n+shrink) * learned(tag)
// The rating anchor makes the rating-only baseline a special case (residual = offsets = 0).
//
// Two probability scales, never mixed:
//   - calibrated: P(solve | the student submitted) = σ(a + b·(skill − problem)/100), fitted on
//     public data, used to update skills and for evaluation only;
//   - Codeforces scale: eloProbability(skill, problem), used for the stretch band and for
//     reasons, because submitted attempts are solved ~92% of the time at any gap (T0).

import { bandOf, type Ranker, type Recommendation } from "./planner";

export const SOLVE_WINDOW_DAYS = 30;
/** Verdicts that say nothing about whether the student could solve the problem. */
export const IGNORED_VERDICTS = new Set(["COMPILATION_ERROR", "SKIPPED", "TESTING", ""]);
/** Rating assumed before a student's first rated contest (R11). */
export const UNRATED_START = 800;
/** Fewer attempts than this on a tag: the reason says the skill is estimated from the rating and the population priors. */
export const EVIDENCE_FOR_REASON = 3;

export type Submission = { problemKey: string; verdict: string; at: number /* unix seconds */; rating: number | null; problemRating: number | null };
export type Attempt = { problemKey: string; at: number; solved: boolean; rating: number | null; problemRating: number | null };

/** Collapse one student's submissions (any order) into attempts, oldest first. */
export function toAttempts(submissions: Submission[]): Attempt[] {
  const byProblem = new Map<string, Submission[]>();
  for (const item of submissions) {
    if (IGNORED_VERDICTS.has(item.verdict)) continue;
    const list = byProblem.get(item.problemKey);
    if (list) list.push(item); else byProblem.set(item.problemKey, [item]);
  }
  const attempts: Attempt[] = [];
  for (const [problemKey, list] of byProblem) {
    list.sort((a, b) => a.at - b.at);
    const first = list[0];
    const deadline = first.at + SOLVE_WINDOW_DAYS * 86_400;
    const solved = list.some(item => item.verdict === "OK" && item.at <= deadline);
    attempts.push({ problemKey, at: first.at, solved, rating: first.rating, problemRating: first.problemRating ?? list.find(i => i.problemRating !== null)?.problemRating ?? null });
  }
  return attempts.sort((a, b) => a.at - b.at || a.problemKey.localeCompare(b.problemKey));
}

/** P(solve) for skill `theta` against difficulty `b` on the Codeforces scale. */
export function eloProbability(theta: number, b: number): number {
  return 1 / (1 + Math.pow(10, (b - theta) / 400));
}

export type Priors = {
  version: 1; dataset: string; cutoff: string;
  /** Calibration σ(a + b·gap/100). */
  a: number; b: number;
  /** Learning rates (rating points per unit of error) for the residual and the tag offsets, and the shrinkage count. */
  residualRate: number; tagRate: number; shrink: number;
  bucketSize: number;
  /** Prior offset in rating points per tag and rating bucket (bucket = floor(rating / bucketSize) * bucketSize). */
  tags: Record<string, Record<string, number>>;
};
export const NEUTRAL_PRIORS: Priors = { version: 1, dataset: "none", cutoff: "none", a: 2.5379, b: 0.168, residualRate: 0, tagRate: 0, shrink: 1, bucketSize: 200, tags: {} };

export type SkillState = { residual: number; attempts: number; tags: Map<string, { learned: number; n: number }> };
export function newState(): SkillState { return { residual: 0, attempts: 0, tags: new Map() }; }

export function priorOffset(priors: Priors, tag: string, rating: number): number {
  const bucket = Math.floor(rating / priors.bucketSize) * priors.bucketSize;
  return priors.tags[tag]?.[String(bucket)] ?? 0;
}
export function tagOffset(state: SkillState, priors: Priors, tag: string, rating: number): number {
  const own = state.tags.get(tag);
  return priorOffset(priors, tag, rating) + (own ? own.n / (own.n + priors.shrink) * own.learned : 0);
}
/** Skill in rating points for a problem with these tags. Untagged problems use the overall skill. */
export function skillFor(state: SkillState, priors: Priors, rating: number, tags: readonly string[]): number {
  const overall = rating + state.residual;
  if (!tags.length) return overall;
  return overall + tags.reduce((sum, tag) => sum + tagOffset(state, priors, tag, rating), 0) / tags.length;
}
/** How much of a topic offset holds up in real contests (docs/SOLVE_CHANCE_EVAL.md). The personal residual doesn't, so it is left out. */
export const TOPIC_WEIGHT = 0.09;
/** Topic level shown to students, and the difficulty their practice sets start from: the rating with a small topic adjustment. */
export function topicLevel(state: SkillState, priors: Priors, rating: number, tags: readonly string[]): number {
  return tags.length ? rating + TOPIC_WEIGHT * tags.reduce((sum, tag) => sum + tagOffset(state, priors, tag, rating), 0) / tags.length : rating;
}
export function calibrated(priors: Pick<Priors, "a" | "b">, gap: number): number {
  return 1 / (1 + Math.exp(-(priors.a + priors.b * gap / 100)));
}
/** Calibrated P(solve | submitted): evaluation only. */
export function predict(state: SkillState, priors: Priors, rating: number, problemRating: number, tags: readonly string[]): number {
  return calibrated(priors, skillFor(state, priors, rating, tags) - problemRating);
}
/** Record one attempt's outcome (call after predicting it). */
export function update(state: SkillState, priors: Priors, rating: number, problemRating: number, tags: readonly string[], solved: boolean) {
  const error = (solved ? 1 : 0) - predict(state, priors, rating, problemRating, tags);
  state.residual += priors.residualRate * error;
  state.attempts++;
  for (const tag of tags) {
    const own = state.tags.get(tag) ?? { learned: 0, n: 0 };
    own.learned += priors.tagRate * error / tags.length; own.n++;
    state.tags.set(tag, own);
  }
}

export type SkillAttempt = { at: number; solved: boolean; rating: number; problemRating: number; tags: readonly string[] };
/** Replay a student's attempts, oldest first. */
export function fitStudent(attempts: readonly SkillAttempt[], priors: Priors): SkillState {
  const state = newState();
  for (const item of [...attempts].sort((a, b) => a.at - b.at)) update(state, priors, item.rating, item.problemRating, item.tags, item.solved);
  return state;
}

/** Rating at unix time `at` from rating changes (oldest first or any order); UNRATED_START before the first one. */
export function ratingAt(changes: readonly { at: number; rating: number }[], at: number): number {
  let best: { at: number; rating: number } | null = null;
  for (const change of changes) if (change.at <= at && (!best || change.at > best.at)) best = change;
  return best?.rating ?? UNRATED_START;
}

/** The problem's tag with the weakest skill: the one a pick trains. */
export function weakestTag(state: SkillState, priors: Priors, rating: number, tags: readonly string[]): string | null {
  let weakest: string | null = null, low = Infinity;
  for (const tag of tags) { const offset = tagOffset(state, priors, tag, rating); if (offset < low || (offset === low && weakest !== null && tag < weakest)) { low = offset; weakest = tag; } }
  return weakest;
}

/** A reason a student can read (R17), on the Codeforces scale. */
export function explain(state: SkillState, priors: Priors, rating: number, problem: { rating: number; tags: readonly string[] }): string {
  const chance = Math.round(100 * eloProbability(skillFor(state, priors, rating, problem.tags), problem.rating));
  const tag = weakestTag(state, priors, rating, problem.tags);
  if (!tag) return `Overall skill ${Math.round(rating + state.residual)} vs problem ${problem.rating}: ${chance}% Codeforces-scale chance`;
  const n = state.tags.get(tag)?.n ?? 0;
  const skill = Math.round(rating + state.residual + tagOffset(state, priors, tag, rating));
  const evidence = n >= EVIDENCE_FOR_REASON ? `from ${n} attempts` : "estimated from your rating and similar students";
  return `${tag} skill ${skill} (${evidence}) vs problem ${problem.rating}: ${chance}% Codeforces-scale chance`;
}

// ---- Daily picks (R12, R16, D35) ----
/** Stretch band on the Codeforces scale; widened once before falling back to the rules ranking. */
export const STRETCH_BAND = [0.4, 0.7] as const;
export const WIDE_BAND = [0.3, 0.8] as const;
/** Codeforces-scale chance each purpose aims for (Q4). */
/** Score bonus (in percentage points of chance) for a problem with a verified analysis, so it wins close calls but never leaves the band. */
export const VERIFIED_PICK_BONUS = 5;
export const PURPOSE_CHANCE: Record<Recommendation["purpose"], number> = { growth: 0.45, speed: 0.7, weakness: 0.55, balanced: 0.55, resume: 0.55, review: 0.55 };

export function stretchRanker(state: SkillState, priors: Priors, rating: number, targetRating: number): Ranker {
  return {
    band: bandOf(rating + state.residual),
    pick(purpose, eligible) {
      const scored = eligible.map(item => {
        const tags = item.tags ?? [];
        const chance = eloProbability(skillFor(state, priors, rating, tags), item.rating);
        const weak = weakestTag(state, priors, rating, tags);
        const weakness = purpose === "weakness" && weak ? -tagOffset(state, priors, weak, rating) / 10 : 0;
        // Problems far above the goal are rarely the best use of the day.
        const score = -100 * Math.abs(chance - PURPOSE_CHANCE[purpose]) + weakness - Math.max(0, item.rating - targetRating - 200) / 20
          + (item.verifiedAnalysis ? VERIFIED_PICK_BONUS : 0);
        return { item, chance, score };
      });
      for (const [low, high] of [STRETCH_BAND, WIDE_BAND]) {
        const inBand = scored.filter(s => s.chance >= low && s.chance <= high).sort((a, b) => b.score - a.score || a.item.key.localeCompare(b.item.key));
        if (inBand.length) return { item: inBand[0].item, reason: explain(state, priors, rating, { rating: inBand[0].item.rating, tags: inBand[0].item.tags ?? [] }) };
      }
      return null;
    },
  };
}

/** Validate a priors file read at startup; a bad file must stop skill mode loudly. */
export function parsePriors(value: unknown): Priors {
  const p = value as Priors;
  const finite = (n: unknown) => typeof n === "number" && Number.isFinite(n);
  if (!p || p.version !== 1 || ![p.a, p.b, p.residualRate, p.tagRate, p.shrink, p.bucketSize].every(finite) || p.b <= 0 || p.shrink <= 0 || p.bucketSize <= 0
    || typeof p.tags !== "object" || Object.values(p.tags).some(row => typeof row !== "object" || Object.values(row).some(v => !finite(v)))) throw new Error("Invalid skill priors file");
  return p;
}
