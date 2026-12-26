// Is the solve chance the skill picker uses right in real contests? Rules and gate: docs/SOLVE_CHANCE_EVAL.md.
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { TRAINING_RATING_RANGE } from "../shared/ratings";
import { problemKey } from "../server/codeforces/types";
import { bandOf } from "../server/training/planner";
import { eloProbability, fitStudent, ratingAt, parsePriors, skillFor, toAttempts, topicLevel, type Priors, type SkillAttempt, type Submission } from "../server/training/skill-model";
import { STUDY } from "./practice-history";
import { random } from "./target-fit";

export const NEWCOMER_CONTESTS = 6, MISS_LIMIT = 0.05;
export const LEVELS = [[800, 1100], [1100, 1300], [1300, 1600], [1600, 1900]] as const;
const GAPS = [-200, -100, 0, 100];

export type Contest = { id: string; at: number; before: number; after: number };
export type Problem = { key: string; rating: number; tags: readonly string[] };
export type Sub = Submission & { type: string };
/** `gap` is rating minus problem; `skillGap` uses the skill picker's estimate instead of the rating, `topicGap` the level shown to students. */
export type Row = { user: number; at: number; holdout: boolean; rating: number; problem: number; gap: number; skillGap: number; topicGap: number; solved: boolean };

/** Every rated problem of every counted contest this person entered. */
export function contestRows(user: number, holdout: boolean, contests: readonly Contest[], seenEarlier: number, subs: readonly Sub[], problems: ReadonlyMap<string, readonly Problem[]>, priors: Priors): Row[] {
  const rows: Row[] = [], changes = contests.map(c => ({ at: c.at, rating: c.after }));
  // Rated before the contest lists start: use that rating until their first listed contest.
  if (contests[0]?.before) changes.unshift({ at: 0, rating: contests[0].before });
  const official = new Map<string, Sub[]>();
  for (const s of subs) if (s.type === "CONTESTANT") { const id = s.problemKey.split(":")[1]; official.set(id, [...(official.get(id) ?? []), s]); }
  contests.forEach((c, i) => {
    const mine = official.get(c.id), set = problems.get(c.id);
    if (!mine || !set || c.at < STUDY.from || seenEarlier + i < NEWCOMER_CONTESTS || c.before < STUDY.minRating || c.before >= STUDY.maxRating) return;
    // Only what was known before their first submission here, as the server would see it.
    const start = Math.min(...mine.map(s => s.at));
    const attempts = toAttempts(subs.filter(s => s.at < start)).flatMap((a): SkillAttempt[] => a.problemRating === null ? [] :
      [{ at: a.at, solved: a.solved, rating: ratingAt(changes, a.at), problemRating: a.problemRating, tags: tagsOf(problems, a.problemKey) }]);
    const state = fitStudent(attempts, priors), solved = new Set(mine.filter(s => s.verdict === "OK").map(s => s.problemKey));
    for (const p of set) rows.push({ user, at: c.at, holdout, rating: c.before, problem: p.rating, gap: c.before - p.rating,
      skillGap: skillFor(state, priors, c.before, p.tags) - p.rating,
      topicGap: topicLevel(state, priors, c.before, p.tags) - p.rating, solved: solved.has(p.key) });
  });
  return rows;
}
const tagIndex = new WeakMap<object, Map<string, readonly string[]>>();
function tagsOf(problems: ReadonlyMap<string, readonly Problem[]>, key: string): readonly string[] {
  let index = tagIndex.get(problems);
  if (!index) tagIndex.set(problems, index = new Map([...problems.values()].flat().map(p => [p.key, p.tags])));
  return index.get(key) ?? [];
}

export type Curve = { a: number; b: number };
export const curveChance = (c: Curve, gap: number) => 1 / (1 + Math.exp(-(c.a + c.b * gap / 400)));
/** Two-parameter logistic regression: Newton's method, halving any step that makes the fit worse. */
export function fitCurve(rows: readonly Row[], gapOf: (r: Row) => number): Curve {
  const total = (a: number, b: number) => { let sum = 0; for (const r of rows) { const z = a + b * gapOf(r) / 400, s = r.solved ? -z : z; sum += s > 30 ? s : Math.log1p(Math.exp(s)); } return sum; };
  let a = 0, b = Math.LN10, best = total(a, b);
  for (let step = 0; step < 50; step++) {
    let ga = 0, gb = 0, haa = 0, hab = 0, hbb = 0;
    for (const r of rows) {
      const x = gapOf(r) / 400, p = 1 / (1 + Math.exp(-(a + b * x))), e = (r.solved ? 1 : 0) - p, w = p * (1 - p);
      ga += e; gb += e * x; haa += w; hab += w * x; hbb += w * x * x;
    }
    const det = haa * hbb - hab * hab;
    if (!(det > 0)) throw new Error("Not enough contest results to fit a curve");
    const da = (hbb * ga - hab * gb) / det, db = (haa * gb - hab * ga) / det;
    if (Math.abs(da) + Math.abs(db) < 1e-9) return { a, b };
    let size = 1, next = total(a + da, b + db);
    while (next > best && size > 1e-6) { size /= 2; next = total(a + size * da, b + size * db); }
    if (next >= best) return { a, b };
    a += size * da; b += size * db; best = next;
  }
  return { a, b };
}

const loss = (p: number, y: boolean) => -Math.log(Math.max(1e-12, y ? p : 1 - p));
const mean = (xs: readonly number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const round = (x: number) => Number(x.toFixed(4));
export function score(rows: readonly Row[], curve: Curve, gapOf: (r: Row) => number) {
  const now = (r: Row) => eloProbability(gapOf(r), 0), refit = (r: Row) => curveChance(curve, gapOf(r));
  const byUser = new Map<number, { n: number; gain: number }>();
  let lossNow = 0, lossRefit = 0;
  for (const r of rows) {
    const x = loss(now(r), r.solved), y = loss(refit(r), r.solved), u = byUser.get(r.user) ?? { n: 0, gain: 0 };
    lossNow += x; lossRefit += y; u.n++; u.gain += x - y; byUser.set(r.user, u);
  }
  const people = [...byUser.values()], rng = random(11);
  const draws = Array.from({ length: 1000 }, () => {
    let n = 0, gain = 0;
    for (let i = 0; i < people.length; i++) { const u = people[Math.floor(rng() * people.length)]; n += u.n; gain += u.gain; }
    return gain / n;
  }).sort((x, y) => x - y);
  const group = (set: readonly Row[]) => {
    const happened = mean(set.map(r => r.solved ? 1 : 0)), current = mean(set.map(now)), fitted = mean(set.map(refit));
    return { n: set.length, happened: round(happened), current: round(current), refit: round(fitted), currentMiss: round(current - happened), refitMiss: round(fitted - happened) };
  };
  const near = rows.filter(r => gapOf(r) >= -200 && gapOf(r) < 200);
  const gaps = GAPS.map(low => ({ gap: [low, low + 100], ...group(near.filter(r => gapOf(r) >= low && gapOf(r) < low + 100)) }));
  const levels = LEVELS.map(([low, high]) => ({ rating: [low, high], ...group(near.filter(r => r.rating >= low && r.rating < high)) }));
  const interval = [round(draws[24]), round(draws[974])], within = (g: { refitMiss: number }) => Math.abs(g.refitMiss) <= MISS_LIMIT;
  const currentMiss = round(mean(gaps.map(g => Math.abs(g.currentMiss))));
  return { rows: rows.length, people: people.length, logLoss: { current: round(lossNow / rows.length), refit: round(lossRefit / rows.length), gain: round((lossNow - lossRefit) / rows.length), interval },
    gaps, levels, currentMiss,
    pass: { better: lossRefit < lossNow && interval[0] > 0, accurateByGap: gaps.every(within), accurateByLevel: levels.every(within), worthChanging: currentMiss >= MISS_LIMIT } };
}

/** What the live rules picker's difficulty choices came to: its band is the rating rounded down to 100. */
export function livePicks(rows: readonly Row[]) {
  return [["speed", -100], ["growth", 0]].map(([purpose, offset]) => {
    const set = rows.filter(r => r.problem === Math.max(TRAINING_RATING_RANGE[0], bandOf(r.rating) + Number(offset)));
    return { purpose, n: set.length, solved: round(mean(set.map(r => r.solved ? 1 : 0))) };
  });
}

export function evaluate(rows: readonly Row[], cutoff: number) {
  const train = rows.filter(r => !r.holdout && r.at < cutoff), late = rows.filter(r => r.at >= cutoff);
  const tests = { unseen: late.filter(r => r.holdout), later: late.filter(r => !r.holdout) };
  const run = (gapOf: (r: Row) => number) => { const curve = fitCurve(train, gapOf); return { curve: { a: round(curve.a), b: round(curve.b) }, unseen: score(tests.unseen, curve, gapOf), later: score(tests.later, curve, gapOf) }; };
  const skill = run(r => r.skillGap), rating = run(r => r.gap), topic = run(r => r.topicGap);
  return { train: train.length, passed: [skill.unseen, skill.later].every(t => Object.values(t.pass).every(Boolean)), skill, rating, topic, livePicks: { unseen: livePicks(tests.unseen), later: livePicks(tests.later) } };
}

export async function load(ratingDir: string, dir: string, catalog: string, priors: Priors, log = console.error) {
  const files = (await readdir(dir)).filter(f => f.endsWith(".csv.gz")).sort(), ids = new Set(files.map(f => f.slice(0, 16)));
  const contests = new Map<string, Contest[]>();
  for (const file of (await readdir(ratingDir)).filter(f => f.endsWith(".csv.gz"))) {
    const text = gunzipSync(await readFile(path.join(ratingDir, file))).toString("latin1");
    for (const line of text ? text.split("\n") : []) {
      const [user, at, before, after] = line.split(",");
      if (ids.has(user)) contests.set(user, [...(contests.get(user) ?? []), { id: String(parseInt(file)), at: Number(at), before: Number(before), after: Number(after) }]);
    }
  }
  const json = JSON.parse(await readFile(catalog, "utf8")), problems = new Map<string, Problem[]>();
  for (const p of (json.result ?? json).problems) {
    const key = problemKey(p);
    if (key && p.contestId && p.rating) problems.set(String(p.contestId), [...(problems.get(String(p.contestId)) ?? []), { key, rating: p.rating, tags: (p.tags ?? []).filter((t: string) => !t.startsWith("*")) }]);
  }
  const rows: Row[] = [];
  let missing = 0;
  for (const [user, file] of files.entries()) {
    const id = file.slice(0, 16), mine = (contests.get(id) ?? []).sort((a, b) => a.at - b.at), text = gunzipSync(await readFile(path.join(dir, file))).toString("latin1");
    if (text === "missing" || !mine.length) { missing++; continue; }
    const subs = (text ? text.split("\n") : []).map((line): Sub => { const [at, key, rating, type, verdict] = line.split(","); return { at: Number(at), problemKey: key, problemRating: rating ? Number(rating) : null, rating: null, type, verdict }; });
    for (const r of contestRows(user, parseInt(id.slice(0, 2), 16) % 5 === 0, mine, mine[0].before === 0 ? 0 : NEWCOMER_CONTESTS, subs, problems, priors)) rows.push(r);
    if ((user + 1) % 500 === 0) log(`${user + 1}/${files.length} people, ${rows.length} rows`);
  }
  return { people: files.length, missing, rows };
}

const usage = `solve-chance: check the skill picker's solve chance against real contests (docs/SOLVE_CHANCE_EVAL.md)

Usage:
  npm run solve-chance -- fit [--cutoff 2025-07-01] [--ratings data/ratings] [--dir data/practice] [--catalog data/cf-problemset.json]

Uses the data that "npm run target -- fetch" and "npm run growth -- fetch" saved, and prints the results as JSON.
Spends money: no.`;
async function main() {
  const args = process.argv.slice(2);
  const value = (flag: string, fallback: string) => { const i = args.indexOf(flag); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
  if (args[0] !== "fit") { console.error(usage); process.exit(args[0] === "--help" ? 0 : 1); }
  const cutoff = Date.parse(`${value("--cutoff", "2025-07-01")}T00:00:00Z`) / 1000, dir = value("--dir", "data/practice");
  if (!Number.isFinite(cutoff)) throw new Error("--cutoff must be a date like 2025-07-01");
  if (!existsSync(dir)) throw new Error(`${dir} is missing; run "npm run growth -- fetch" first`);
  const priors = parsePriors(JSON.parse(await readFile("server/training/skill-priors.json", "utf8")));
  const { rows, ...counts } = await load(value("--ratings", "data/ratings"), dir, value("--catalog", "data/cf-problemset.json"), priors);
  console.log(JSON.stringify({ ...counts, rows: rows.length, ...evaluate(rows, cutoff) }, null, 1));
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
