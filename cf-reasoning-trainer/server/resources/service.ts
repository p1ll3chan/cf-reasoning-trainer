// C6: learning-resource recommendations for club mentors.
// Inputs are only what the sharing page lists as shared with mentors: Codeforces rating and submissions
// (with the catalog's public problem tags). The private skill model, daily plan and streak are never read.
// Rule-based picks are free and always available. The optional AI step ranks those rule candidates and
// explains them; it sees anonymous numbers only (no names or handles), can cite only catalog ids, and runs
// behind a total spend cap with a worst-case reservation per call.
import { createHash } from "node:crypto";
import type { Pool } from "pg";
import { z } from "zod";
import { HttpError } from "../http";
import { requireMembership, requireStudentOf, type Membership } from "../clubs/access";
import { CATALOG_VERSION, RESOURCES, RESOURCE_BY_ID, levelOf, practiceUrl, type Level, type Resource } from "../../shared/resources";
import type { OpenRouterChat } from "./openrouter";

export type FocusTopic = { tag: string; tried: number; solved: number; reason: "low solve rate" | "not practised yet" };
export type PracticeLink = { tag: string; from: number; to: number; url: string };
export type UpcomingContest = { id: number; name: string; startAt: string; url: string };
export type Pick = { id: string; reason: string };
export type AiRanking = { summary: string; picks: Pick[]; model: string; createdAt: string; cached: boolean };
export type Recommendations = {
  scope: "student" | "club"; studentId: number | null; level: Level; rating: number | null; window: number;
  focus: FocusTopic[]; picks: Pick[]; practice: PracticeLink[]; contests: UpcomingContest[];
  resources: Record<string, Resource>; ai: AiRanking | null;
  aiAvailable: boolean; aiOffReason: string | null;
};

export type AiSettings = {
  enabled: boolean; chat: OpenRouterChat | null; modelStudent: string; modelClub: string;
  inputUsdPerM: number; outputUsdPerM: number; spendLimitUsd: number; dailyCallsPerClub: number;
};

const WINDOW_DAYS = 180, MAX_TOKENS = 700, CACHE_DAYS = 7, MIN_TRIED = 3, WEAK_RATE = 0.65;
// Topics a member at each level is expected to have practised (Codeforces tag names).
const CORE: Record<Level, string[]> = {
  beginner: ["implementation", "math", "greedy", "brute force", "sortings", "strings", "constructive algorithms"],
  intermediate: ["binary search", "dp", "number theory", "graphs", "two pointers", "bitmasks", "combinatorics", "dfs and similar", "trees", "data structures", "greedy", "math"],
  advanced: ["dp", "data structures", "graphs", "dsu", "shortest paths", "divide and conquer", "hashing", "geometry", "games", "strings", "combinatorics"],
};
const CONTEST_FILTER: Record<Level, RegExp> = { beginner: /Div\. ?[34]/i, intermediate: /Div\. ?[23]|Educational/i, advanced: /Div\. ?[12]|Global|Educational/i };

const round100 = (n: number) => Math.round(n / 100) * 100;
const windowFor = (rating: number | null) => Math.max(800, round100(rating ?? 800));

type TagStat = { tag: string; tried: number; solved: number };
/** Pick up to three focus topics: lowest solve rate first (with enough attempts), then core topics never tried. */
export function focusTopics(stats: TagStat[], level: Level): FocusTopic[] {
  const weak = stats.filter(s => s.tried >= MIN_TRIED && s.solved / s.tried < WEAK_RATE)
    .sort((a, b) => a.solved / a.tried - b.solved / b.tried || b.tried - a.tried || a.tag.localeCompare(b.tag))
    .map(s => ({ ...s, reason: "low solve rate" as const }));
  const seen = new Set(stats.filter(s => s.tried > 0).map(s => s.tag));
  const untouched = CORE[level].filter(t => !seen.has(t)).map(tag => ({ tag, tried: 0, solved: 0, reason: "not practised yet" as const }));
  return [...weak, ...untouched].slice(0, 3);
}

/** Score catalog entries against focus topics (weights 3, 2, 1) and level; the best six are AI candidates. */
export function candidates(focus: FocusTopic[], level: Level): Resource[] {
  const scored = RESOURCES.map(r => {
    const topic = focus.reduce((n, f, i) => n + (r.topics.includes(f.tag) ? 3 - i : 0), 0);
    return { r, topic, score: topic + (r.levels.includes(level) ? 2 : 0) + (r.free ? 0.5 : 0) };
  }).filter(x => x.topic > 0 && x.r.levels.includes(level));
  return scored.sort((a, b) => b.score - a.score || a.r.id.localeCompare(b.r.id)).slice(0, 6).map(x => x.r);
}

function ruleReason(r: Resource, focus: FocusTopic[]) {
  const hits = focus.filter(f => r.topics.includes(f.tag)).map(f => f.tag);
  return `Covers ${hits.join(", ")}. ${r.note}`;
}

// Long text is shortened rather than discarded (a good answer that runs long was already paid for); ids are
// still checked against the candidates below.
const clip = (s: string, n: number) => s.length <= n ? s : `${s.slice(0, s.lastIndexOf(" ", n - 1) > n / 2 ? s.lastIndexOf(" ", n - 1) : n - 1).trimEnd()}…`;
const aiOutput = z.object({
  summary: z.string().trim().min(1).transform(s => clip(s, 300)),
  picks: z.array(z.object({ id: z.string().trim(), reason: z.string().trim().min(1).transform(s => clip(s, 300)) })).min(1),
});
export function parseAiAnswer(content: string) {
  const json = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { const p = aiOutput.safeParse(JSON.parse(json)); return p.success ? p.data : null; } catch { return null; }
}
export const AI_SCHEMA = {
  type: "object", additionalProperties: false, required: ["summary", "picks"],
  properties: {
    summary: { type: "string", description: "One or two sentences for the mentor: what to focus on next and why." },
    picks: { type: "array", minItems: 1, maxItems: 4, items: { type: "object", additionalProperties: false, required: ["id", "reason"],
      properties: { id: { type: "string", description: "A candidate id, copied exactly." }, reason: { type: "string", description: "One sentence tied to the numbers given." } } } },
  },
};
export const SYSTEM = `You help a competitive programming club mentor choose learning resources.
You get anonymous Codeforces numbers (rating band, per-topic problems tried and solved) and a list of candidate resources.
Pick 2 to 4 candidates, best first, and copy their ids exactly. Never mention a resource, book, course, camp or link that is not in the candidate list.
For each pick, write one plain sentence that ties it to the numbers. Then write a one- or two-sentence summary of what to focus on.
Do not invent statistics, names or ratings. Keep it encouraging and specific.`;

export function createResourceService(pool: Pool, ai: AiSettings) {
  async function scopeFor(clubId: number, viewerId: number, studentId: number | null) {
    const m = await requireMembership(pool, clubId, viewerId, "seeStudents");
    if (studentId !== null) await requireStudentOf(pool, m, studentId);
    return m;
  }

  /** Per-tag tried/solved from Codeforces submissions in the window, for the given users' active profiles. */
  async function tagStats(userIds: number[]) {
    const { rows } = await pool.query<{ userId: number; tag: string; tried: number; solved: number }>(
      `select p.user_id as "userId", t.tag, count(distinct s.problem_key)::int as tried,
         count(distinct s.problem_key) filter (where s.verdict='OK')::int as solved
       from user_cf_profiles p join user_cf_submissions s on s.profile_id=p.id
       join cf_problems cp on cp.key=s.problem_key cross join lateral unnest(cp.tags) as t(tag)
       where p.active and p.user_id=any($1::int[]) and s.created_at >= now()-make_interval(days => $2) and t.tag not like '*%'
       group by 1,2`, [userIds, WINDOW_DAYS]);
    return rows;
  }

  async function students(m: Membership) {
    const { rows } = await pool.query<{ userId: number; rating: number | null }>(
      `select cm.user_id as "userId", p.rating from club_memberships cm left join user_cf_profiles p on p.user_id=cm.user_id and p.active
       where cm.club_id=$1 and cm.role='student'`, [m.clubId]);
    return rows;
  }

  async function upcoming(level: Level) {
    const { rows } = await pool.query<{ id: number; name: string; startAt: Date }>(
      `select id, name, start_at as "startAt" from cf_contests where phase='BEFORE' and start_at between now() and now()+interval '14 days' order by start_at limit 20`);
    return rows.filter(c => CONTEST_FILTER[level].test(c.name)).slice(0, 3)
      .map(c => ({ id: c.id, name: c.name, startAt: c.startAt.toISOString(), url: `https://codeforces.com/contests/${c.id}` }));
  }

  async function build(m: Membership, studentId: number | null) {
    let rating: number | null, stats: TagStat[];
    if (studentId !== null) {
      const { rows: [p] } = await pool.query<{ rating: number | null }>("select rating from user_cf_profiles where user_id=$1 and active", [studentId]);
      rating = p?.rating ?? null;
      stats = (await tagStats([studentId])).map(({ tag, tried, solved }) => ({ tag, tried, solved }));
    } else {
      // Club view: each topic's totals across current students, and the club's median rating.
      const list = await students(m);
      const ratings = list.map(s => s.rating).filter((r): r is number => r !== null).sort((a, b) => a - b);
      rating = ratings.length ? ratings[Math.floor((ratings.length - 1) / 2)] : null;
      const byTag = new Map<string, TagStat>();
      for (const s of await tagStats(list.map(x => x.userId))) {
        const t = byTag.get(s.tag) ?? { tag: s.tag, tried: 0, solved: 0 };
        t.tried += s.tried; t.solved += s.solved; byTag.set(s.tag, t);
      }
      stats = [...byTag.values()];
    }
    const level = levelOf(rating), window = windowFor(rating), focus = focusTopics(stats, level), cands = candidates(focus, level);
    return { level, rating, window, focus, cands,
      picks: cands.slice(0, 3).map(r => ({ id: r.id, reason: ruleReason(r, focus) })),
      practice: focus.map(f => ({ tag: f.tag, from: window, to: window + 200, url: practiceUrl(f.tag, window, window + 200) })),
      contests: await upcoming(level) };
  }

  const model = (studentId: number | null) => studentId === null ? ai.modelClub : ai.modelStudent;
  const inputsHash = (studentId: number | null, b: Awaited<ReturnType<typeof build>>) => createHash("sha256").update(JSON.stringify({
    v: CATALOG_VERSION, model: model(studentId), studentId, level: b.level, band: b.window, focus: b.focus, cands: b.cands.map(c => c.id) })).digest("hex");

  async function cached(clubId: number, hash: string): Promise<AiRanking | null> {
    const { rows: [row] } = await pool.query<{ payload: { summary: string; picks: Pick[] }; model: string; createdAt: Date }>(
      `select payload, model, created_at as "createdAt" from resource_recommendations
       where club_id=$1 and inputs_hash=$2 and created_at >= now()-make_interval(days => $3)`, [clubId, hash, CACHE_DAYS]);
    return row ? { ...row.payload, model: row.model, createdAt: row.createdAt.toISOString(), cached: true } : null;
  }

  async function spent() {
    const { rows: [r] } = await pool.query<{ total: number }>(`select coalesce(sum(case status when 'settled' then cost_usd when 'failed' then 0 else reserved_usd end),0)::float8 as total from ai_spend`);
    return r.total;
  }

  function offReason(): string | null {
    if (!ai.enabled || !ai.chat) return "AI recommendations are switched off on this server.";
    return null;
  }

  function present(b: Awaited<ReturnType<typeof build>>, studentId: number | null, aiRanking: AiRanking | null): Recommendations {
    const ids = new Set([...b.cands.map(c => c.id), ...(aiRanking?.picks.map(p => p.id) ?? [])]);
    return { scope: studentId === null ? "club" : "student", studentId, level: b.level, rating: b.rating, window: b.window,
      focus: b.focus, picks: b.picks, practice: b.practice, contests: b.contests,
      resources: Object.fromEntries([...ids].map(id => [id, RESOURCE_BY_ID.get(id)!])), ai: aiRanking,
      aiAvailable: offReason() === null, aiOffReason: offReason() };
  }

  return {
    /** Free: rule-based picks, plus an AI ranking if one is cached for exactly these inputs. */
    async get(clubId: number, viewerId: number, studentId: number | null): Promise<Recommendations> {
      const m = await scopeFor(clubId, viewerId, studentId);
      const b = await build(m, studentId);
      return present(b, studentId, b.cands.length ? await cached(m.clubId, inputsHash(studentId, b)) : null);
    },

    /** Paid (unless cached): ask the model to rank and explain the rule candidates. */
    async rank(clubId: number, viewerId: number, studentId: number | null): Promise<Recommendations> {
      const m = await scopeFor(clubId, viewerId, studentId);
      const b = await build(m, studentId);
      if (!b.cands.length) throw new HttpError(409, "There's nothing to rank yet: no matching resources for this level and topics.");
      const hash = inputsHash(studentId, b);
      const hit = await cached(m.clubId, hash);
      if (hit) return present(b, studentId, hit);
      const off = offReason();
      if (off) throw new HttpError(503, off);

      const user = JSON.stringify({
        scope: studentId === null ? "whole club (totals across students)" : "one student",
        level: b.level, rating_band: b.rating === null ? "unrated" : `${round100(b.rating)}`, window_days: WINDOW_DAYS,
        focus_topics: b.focus.map(f => ({ topic: f.tag, problems_tried: f.tried, problems_solved: f.solved, why: f.reason })),
        candidates: b.cands.map(c => ({ id: c.id, title: c.title, kind: c.kind, free: c.free, levels: c.levels, topics: c.topics, note: c.note })),
      });
      const modelId = model(studentId);
      // Worst case: ~3 characters per input token, the full output allowance, plus 25% margin.
      const reserve = ((SYSTEM.length + user.length) / 3 * ai.inputUsdPerM + MAX_TOKENS * ai.outputUsdPerM) / 1e6 * 1.25;

      const client = await pool.connect();
      let spendId: number;
      try {
        await client.query("begin");
        await client.query("select pg_advisory_xact_lock(82461011)");
        const { rows: [{ total }] } = await client.query<{ total: number }>(`select coalesce(sum(case status when 'settled' then cost_usd when 'failed' then 0 else reserved_usd end),0)::float8 as total from ai_spend`);
        if (total + reserve > ai.spendLimitUsd) throw new HttpError(503, "The AI budget for this server is used up. Rule-based picks still work.");
        const { rows: [{ n }] } = await client.query<{ n: number }>("select count(*)::int as n from ai_spend where club_id=$1 and created_at >= now()-interval '1 day'", [m.clubId]);
        if (n >= ai.dailyCallsPerClub) throw new HttpError(429, "This club has used today's AI recommendations. Try again tomorrow.");
        ({ rows: [{ id: spendId }] } = await client.query<{ id: number }>(
          "insert into ai_spend(feature,model,club_id,reserved_usd) values('resources',$1,$2,$3) returning id", [modelId, m.clubId, reserve]));
        await client.query("commit");
      } catch (e) { await client.query("rollback").catch(() => {}); throw e; } finally { client.release(); }

      const result = await ai.chat!({ model: modelId, system: SYSTEM, user, schema: AI_SCHEMA, maxTokens: MAX_TOKENS });
      if (!result.ok) {
        await pool.query("update ai_spend set status=$2, settled_at=now() where id=$1", [spendId, result.sent ? "unknown" : "failed"]);
        throw new HttpError(502, `The AI step failed (${result.reason}). Rule-based picks still work.`);
      }
      const cost = result.costUsd ?? (result.promptTokens !== null && result.completionTokens !== null
        ? (result.promptTokens * ai.inputUsdPerM + result.completionTokens * ai.outputUsdPerM) / 1e6 : reserve);
      await pool.query("update ai_spend set status='settled', cost_usd=$2, settled_at=now() where id=$1", [spendId, cost]);

      // Keep only valid, distinct candidate ids; if the model cited nothing usable, fall back to the rules.
      const allowed = new Set(b.cands.map(c => c.id));
      const parsed = parseAiAnswer(result.content);
      const seen = new Set<string>();
      const picks = (parsed?.picks ?? []).filter(p => allowed.has(p.id) && !seen.has(p.id) && seen.add(p.id)).slice(0, 4);
      if (!parsed || !picks.length) throw new HttpError(502, "The AI answer didn't cite any catalog resource, so it was discarded. Rule-based picks still work.");
      const payload = { summary: parsed.summary, picks };
      await pool.query(`insert into resource_recommendations(club_id,student_id,inputs_hash,model,payload,created_by) values($1,$2,$3,$4,$5,$6)
        on conflict (club_id,inputs_hash) do update set payload=excluded.payload, model=excluded.model, created_by=excluded.created_by, created_at=now()`,
        [m.clubId, studentId, hash, modelId, payload, viewerId]);
      return present(b, studentId, { ...payload, model: modelId, createdAt: new Date().toISOString(), cached: false });
    },

    /** Server-wide spend so far (settled costs plus open or unknown reservations) against the cap. */
    async budget() { return { spentUsd: await spent(), limitUsd: ai.spendLimitUsd }; },
  };
}
export type ResourceService = ReturnType<typeof createResourceService>;
