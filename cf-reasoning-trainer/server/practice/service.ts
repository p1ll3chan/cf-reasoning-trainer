// U2 practice workspace, U4 analytics and U7 settings. Everything here reads or writes the caller's own rows.
// Code runs only through the sandboxed runner (server/reasoning/runner.ts, D47); no paid AI call anywhere (D45).
import type { Pool } from "pg";
import { HttpError } from "../http";
import { judge, runnerAvailable, type JudgeResult } from "../reasoning/runner";
import { DEFAULT_APPEARANCE, type Appearance } from "../../shared/practice";
import { TRAINING_RATING_RANGE } from "../../shared/ratings";

const DAY = 86_400_000;

/** Least-squares slope of rating over time, in points per day. */
export function ratingTrend(points: Array<{ at: Date; rating: number }>) {
  if (points.length < 2) return null;
  const xs = points.map(p => p.at.getTime() / DAY), ys = points.map(p => p.rating);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  if (den === 0) return null;
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / den;
  const residual = Math.sqrt(ys.reduce((s, y, i) => s + (y - (my + slope * (xs[i] - mx))) ** 2, 0) / Math.max(1, ys.length - 2));
  return { slope, residual };
}

export function createPracticeService(pool: Pool, options: { judge?: typeof judge; runnerAvailable?: () => Promise<boolean> } = {}) {
  const runJudge = options.judge ?? judge;
  const runnerReady = options.runnerAvailable ?? (() => runnerAvailable());

  async function problem(problemKey: string) {
    const { rows: [row] } = await pool.query<{ key: string; name: string; rating: number | null; url: string | null; tags: string[] | null; contest_id: number; problem_index: string }>(
      "select key,name,rating,url,tags,contest_id,problem_index from cf_problems where key=$1", [problemKey]);
    if (!row) throw new HttpError(404, "Problem not found");
    return row;
  }

  async function workspace(userId: number, problemKey: string) {
    const p = await problem(problemKey);
    const { rows: [w] } = await pool.query("select source,notes,samples,updated_at from practice_workspaces where user_id=$1 and problem_key=$2", [userId, problemKey]);
    const { rows: [solved] } = await pool.query(`select exists(select 1 from user_cf_submissions s join user_cf_profiles pr on pr.id=s.profile_id and pr.active
      where pr.user_id=$1 and s.problem_key=$2 and s.verdict='OK') as ok`, [userId, problemKey]);
    return { problem: { key: p.key, name: p.name, rating: p.rating, url: p.url, tags: p.tags ?? [], contestId: p.contest_id, index: p.problem_index },
      source: w?.source ?? "", notes: w?.notes ?? "", samples: (w?.samples ?? []) as Array<{ input: string; output: string }>, updatedAt: w?.updated_at ?? null,
      solved: Boolean(solved?.ok), coach: { runner: await runnerReady() } };
  }

  async function save(userId: number, problemKey: string, input: { source?: string; notes?: string; samples?: Array<{ input: string; output: string }> }) {
    await problem(problemKey);
    await pool.query(`insert into practice_workspaces(user_id,problem_key,source,notes,samples) values($1,$2,coalesce($3,''),coalesce($4,''),coalesce($5::jsonb,'[]'))
      on conflict(user_id,problem_key) do update set source=coalesce($3,practice_workspaces.source), notes=coalesce($4,practice_workspaces.notes),
      samples=coalesce($5::jsonb,practice_workspaces.samples), updated_at=now()`,
      [userId, problemKey, input.source ?? null, input.notes ?? null, input.samples ? JSON.stringify(input.samples) : null]);
    return { ok: true, savedAt: new Date().toISOString() };
  }

  async function run(userId: number, problemKey: string, input: { source: string; samples: Array<{ input: string; output: string }> }): Promise<JudgeResult> {
    await problem(problemKey);
    await save(userId, problemKey, { source: input.source, samples: input.samples });
    // Samples are checked by the same sandbox as official tests; limits follow typical Codeforces ones.
    return runJudge({ language: "cpp17", source: input.source, tests: input.samples, timeLimitMs: 2000, memoryLimitMb: 256 });
  }

  /** U4: the caller's real history as chart series, plus an honest trend projection to the target. */
  async function analytics(userId: number) {
    const { rows: [profile] } = await pool.query<{ id: number; rating: number | null; handle: string }>("select id,rating,handle from user_cf_profiles where user_id=$1 and active", [userId]);
    if (!profile) return null;
    const { rows: [goal] } = await pool.query<{ target_rating: number; deadline: string; focus_tags: string[] }>("select target_rating,deadline::text,focus_tags from training_goals where user_id=$1", [userId]);
    const { rows: history } = await pool.query<{ at: Date; rating: number; contest: string }>(
      "select rating_update_at as at,new_rating as rating,contest_name as contest from user_cf_rating_changes where profile_id=$1 order by rating_update_at", [profile.id]);
    const { rows: verdicts } = await pool.query<{ verdict: string; n: number }>(
      "select coalesce(verdict,'UNKNOWN') as verdict,count(*)::int as n from user_cf_submissions where profile_id=$1 group by 1 order by 2 desc", [profile.id]);
    const { rows: daily } = await pool.query<{ day: string; solved: number; tried: number }>(`with firsts as (select problem_key,min(created_at) filter (where verdict='OK') as ok_at,min(created_at) as tried_at
        from user_cf_submissions where profile_id=$1 group by problem_key)
      select d::date::text as day,(select count(*)::int from firsts where ok_at::date=d::date) as solved,(select count(*)::int from firsts where tried_at::date=d::date) as tried
      from generate_series(current_date-29,current_date,interval '1 day') d order by d`, [profile.id]);
    const { rows: bands } = await pool.query<{ band: number; solved: number }>(`select (p.rating/100)*100 as band,count(distinct s.problem_key)::int as solved
      from user_cf_submissions s join cf_problems p on p.key=s.problem_key where s.profile_id=$1 and s.verdict='OK' and p.rating is not null group by 1 order by 1`, [profile.id]);
    const { rows: tags } = await pool.query<{ tag: string; solved: number; tried: number }>(`with per as (select s.problem_key,bool_or(s.verdict='OK') as ok from user_cf_submissions s where s.profile_id=$1 group by 1)
      select t as tag,count(*) filter (where per.ok)::int as solved,count(*)::int as tried from per join cf_problems p on p.key=per.problem_key, unnest(p.tags) t
      where t not in ('*special') group by t order by 2 desc limit 14`, [profile.id]);

    const recent = history.filter(h => h.at.getTime() >= Date.now() - 180 * DAY);
    const trend = ratingTrend((recent.length >= 3 ? recent : history).map(h => ({ at: h.at, rating: h.rating })));
    const current = profile.rating ?? history.at(-1)?.rating ?? null;
    let projection: null | { days: number; expected: number; low: number; high: number; reachDays: number | null; basis: string } = null;
    if (goal && current !== null && trend) {
      const days = Math.max(0, Math.round((Date.parse(`${goal.deadline}T00:00:00Z`) - Date.now()) / DAY));
      const expected = Math.round(current + trend.slope * days);
      const spread = Math.round(Math.max(50, trend.residual));
      const clamp = (n: number) => Math.max(0, Math.min(TRAINING_RATING_RANGE[1] + 500, n));
      projection = { days, expected: clamp(expected), low: clamp(expected - spread), high: clamp(expected + spread),
        reachDays: trend.slope > 0 && goal.target_rating > current ? Math.round((goal.target_rating - current) / trend.slope) : null,
        basis: `Straight-line trend of ${recent.length >= 3 ? recent.length : history.length} rated contests (${trend.slope >= 0 ? "+" : ""}${(trend.slope * 30).toFixed(0)} a month). A trend, not a promise.` };
    }
    const solvedTotal = bands.reduce((s, b) => s + b.solved, 0);
    return { handle: profile.handle, rating: current, target: goal?.target_rating ?? null, deadline: goal?.deadline ?? null,
      history: history.map(h => ({ at: h.at.toISOString(), rating: h.rating, contest: h.contest })), verdicts, daily, bands, tags, projection, solvedTotal,
      last30: { solved: daily.reduce((s, d) => s + d.solved, 0), activeDays: daily.filter(d => d.tried > 0).length } };
  }

  async function appearance(userId: number): Promise<Appearance> {
    const { rows: [row] } = await pool.query<{ appearance: Partial<Appearance> }>("select appearance from users where id=$1", [userId]);
    return { ...DEFAULT_APPEARANCE, ...(row?.appearance ?? {}) };
  }
  async function setAppearance(userId: number, value: Appearance) {
    await pool.query("update users set appearance=$2::jsonb where id=$1", [userId, JSON.stringify(value)]);
    return value;
  }

  async function focus(userId: number) {
    const { rows: [goal] } = await pool.query<{ focus_tags: string[] }>("select focus_tags from training_goals where user_id=$1", [userId]);
    const { rows: tags } = await pool.query<{ tag: string; n: number }>(`select t as tag,count(*)::int as n from cf_problems, unnest(tags) t
      where rating between $1 and $2 and t <> '*special' group by t order by 2 desc limit 40`, TRAINING_RATING_RANGE as unknown as number[]);
    return { tags: goal?.focus_tags ?? [], available: tags };
  }
  async function setFocus(userId: number, tags: string[]) {
    const { rowCount } = await pool.query("update training_goals set focus_tags=$2::jsonb,updated_at=now() where user_id=$1", [userId, JSON.stringify([...new Set(tags)])]);
    if (!rowCount) throw new HttpError(409, "Set your rating goal first, then pick focus topics");
    return { tags: [...new Set(tags)] };
  }

  /** Builds a sheet of unsolved Codeforces problems on the chosen topics in a rating range (U7). */
  async function createFocusSet(userId: number, input: { tags: string[]; count: number; low: number; high: number }) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const { rows: picks } = await client.query<{ key: string; name: string; url: string; contest_id: number; problem_index: string; rating: number }>(
        `select p.key,p.name,coalesce(p.url,'https://codeforces.com/problemset/problem/'||p.contest_id||'/'||p.problem_index) as url,p.contest_id,p.problem_index,p.rating
         from cf_problems p where p.in_problemset and p.rating between $2 and $3 and p.tags && $4::text[]
           and not exists(select 1 from user_cf_submissions s join user_cf_profiles pr on pr.id=s.profile_id and pr.active where pr.user_id=$1 and s.problem_key=p.key and s.verdict='OK')
         order by p.rating, coalesce(p.solved_count,0) desc, p.key limit $5`, [userId, input.low, input.high, input.tags, input.count]);
      if (!picks.length) throw new HttpError(409, "No unsolved problems match those topics and ratings yet");
      const title = `${input.tags.join(" + ")} · ${input.low}-${input.high}`.slice(0, 120);
      const { rows: [sheet] } = await client.query<{ id: number }>("insert into sheets(owner_id,title,source_name,color,wallpaper,sticker) values($1,$2,'Focus set','amber','grid','target') returning id", [userId, title]);
      for (const [i, p] of picks.entries())
        await client.query("insert into sheet_items(sheet_id,position,url,title,contest_id,problem_index) values($1,$2,$3,$4,$5,$6)", [sheet.id, i + 1, p.url, `${p.name} (${p.rating})`, p.contest_id, p.problem_index]);
      await client.query("commit");
      return { id: sheet.id, title, count: picks.length };
    } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
  }

  return { workspace, save, run, analytics, appearance, setAppearance, focus, setFocus, createFocusSet };
}
export type PracticeService = ReturnType<typeof createPracticeService>;
