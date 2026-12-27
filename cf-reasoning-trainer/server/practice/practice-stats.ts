// The numbers behind the club leaderboard and leagues: active days, streak and topics over the last 30 days.
import type { Pool } from "pg";
import type { PracticeStats } from "../../shared/leagues";

export type Consistency = (userIds: number[]) => Promise<Map<number, { streak: number; heatmap: Array<{ day: string; count: number }> }>>;
export type PracticeRow = PracticeStats & { solved30: number; topTags: string[] };

export async function practiceStats(pool: Pool, consistency: Consistency, userIds: number[]): Promise<Map<number, PracticeRow>> {
  const [{ rows }, days] = await Promise.all([pool.query<{ userId: number; solved30: number; tags30: number; tags: string[] | null }>(
    `with firsts as (select p.user_id,s.problem_key,min(s.created_at) as at_ from user_cf_submissions s join user_cf_profiles p on p.id=s.profile_id and p.active
       where s.verdict='OK' and p.user_id = any($1::int[]) group by 1,2)
     select f.user_id as "userId",count(distinct f.problem_key)::int as solved30,count(distinct t)::int as tags30,array_agg(distinct t) filter (where t is not null) as tags
     from firsts f left join cf_problems cp on cp.key=f.problem_key left join lateral unnest(cp.tags) t on t<>'*special'
     where f.at_ >= now()-interval '30 days' group by 1`, [userIds]), consistency(userIds)]);
  const solved = new Map(rows.map(r => [r.userId, r]));
  return new Map(userIds.map(id => { const c = days.get(id)!, s = solved.get(id);
    return [id, { streak: c.streak, activeDays30: c.heatmap.slice(-30).filter(d => d.count > 0).length, solved30: s?.solved30 ?? 0, tags30: s?.tags30 ?? 0, topTags: (s?.tags ?? []).slice(0, 5) }] as const; }));
}
