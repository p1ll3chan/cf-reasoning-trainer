// The student Home page in one read. Everything here is the caller's own data, or what their clubs already show them.
import type { Pool } from "pg";
import type { ContestFeed } from "../clubs/contest-feed";
import { practiceStats } from "../practice/practice-stats";
import type { createSheetService } from "../sheets/service";
import { HOME_LIMITS, pickContests, type ClubNews, type HomeContest, type HomeFeed, type HomeWeek, type HomeWin, type UnfinishedProblem } from "../../shared/home";

export function createHomeService(pool: Pool, feed: ContestFeed, sheets: Pick<ReturnType<typeof createSheetService>, "finished" | "consistency">) {
  async function contests(userId: number) {
    // Never waits for the contest sites: saved contests are shown and the page asks again while a site is still loading.
    void feed.refresh().catch(() => undefined);
    // A contest that has run for over five hours is one of the week-long ones, not something to join now.
    const { rows } = await pool.query<HomeContest>(`select * from (
        select source||':'||external_id as id,source as kind,name as title,starts_at as "startsAt",ends_at as "endsAt",url,null::int as "clubId",null as "clubName" from contest_events
        union all select 'club-contest:'||c.id,'club-contest',c.title,c.starts_at,c.starts_at+c.duration_minutes*interval '1 minute',null,c.club_id,k.name
          from club_contests c join club_memberships m on m.club_id=c.club_id and m.user_id=$1 join clubs k on k.id=c.club_id) x
      where "endsAt">now() and "startsAt">now()-interval '5 hours' order by "startsAt",title,id limit 100`, [userId]);
    const { rows: [state] } = await pool.query<{ loading: boolean }>("select coalesce(bool_or(refreshed_at is null and not failing),false) as loading from contest_sources");
    return { contests: pickContests(rows), contestsLoading: state.loading };
  }

  /** Tried in a contest, never solved, and within reach of the student's rating. The same problem in the other division's round counts as solved. */
  async function unfinished(userId: number) {
    const { rows } = await pool.query<UnfinishedProblem>(`with mine as (select s.*,p.rating as my_rating from user_cf_submissions s join user_cf_profiles p on p.id=s.profile_id and p.active where p.user_id=$1),
      tried as (select problem_key,max(created_at) as at_,count(*)::int as tries,max(my_rating) as my_rating from mine
        where problem_key is not null and participant_type in ('CONTESTANT','OUT_OF_COMPETITION','VIRTUAL') and verdict is not null and verdict not in ('OK','TESTING','SKIPPED','COMPILATION_ERROR')
          and created_at>now()-make_interval(days => $2) group by problem_key)
      select t.problem_key as "problemKey",q.name,q.rating,c.name as contest,t.at_ as "triedAt",t.tries from tried t join cf_problems q on q.key=t.problem_key left join cf_contests c on c.id=q.contest_id
      where q.contest_id is not null and (q.rating is null or q.rating<=coalesce(t.my_rating,800)+$3)
        and coalesce(c.start_at+c.duration_seconds*interval '1 second',t.at_+interval '5 hours')<now()
        and not exists(select 1 from mine o where o.verdict='OK' and (o.problem_key=t.problem_key or (o.problem_name=q.name and abs(o.problem_contest_id-q.contest_id)<=1)))
      order by t.at_ desc,t.problem_key limit $4`, [userId, HOME_LIMITS.unfinishedDays, HOME_LIMITS.reach, HOME_LIMITS.unfinished]);
    return rows;
  }

  /** The last seven days and the seven before. Solves and practice days count like the streak: a first solve or a sheet tick. */
  async function weeks(userId: number, fallbackTimeZone?: string): Promise<[HomeWeek, HomeWeek]> {
    const { rows: [goal] } = await pool.query<{ tz: string }>("select time_zone as tz from training_goals where user_id=$1", [userId]);
    const { rows } = await pool.query<HomeWeek & { ago: number }>(`with today as (select (now() at time zone $2)::date as d),
      solves as (select (min(s.created_at) at time zone $2)::date as d from user_cf_submissions s join user_cf_profiles p on p.id=s.profile_id and p.active
        where p.user_id=$1 and s.verdict='OK' and s.problem_key is not null group by s.problem_key),
      ticks as (select (checked_at at time zone $2)::date as d from sheet_item_checks where user_id=$1)
      select w.ago,(select count(*)::int from solves where today.d-d between w.ago*7 and w.ago*7+6) as solved,
        (select count(distinct x.d)::int from (select d from solves union all select d from ticks) x where today.d-x.d between w.ago*7 and w.ago*7+6) as days,
        (select coalesce(round(sum(a.thinking_ms+a.implementation_ms)/60000.0),0)::int from training_assignments a where a.user_id=$1 and today.d-a.day between w.ago*7 and w.ago*7+6) as minutes
      from today,(values (0),(1)) w(ago) order by w.ago`, [userId, goal?.tz ?? fallbackTimeZone ?? "UTC"]);
    const [week, before] = rows.map(({ solved, days, minutes }) => ({ solved, days, minutes }));
    return [week, before];
  }

  /** What was added for this student since they joined each club. Their own additions (a club lead's) aren't news to them. */
  async function news(userId: number) {
    const { rows } = await pool.query<ClubNews>(`with mine as (select m.club_id,m.joined_at,k.name from club_memberships m join clubs k on k.id=m.club_id where m.user_id=$1)
      select x.id,x.kind,x.club_id as "clubId",mine.name as "clubName",x.title,x.at_ as at from (
        select 'assignment:'||a.id as id,'assignment' as kind,a.club_id,p.name as title,a.created_at as at_,a.mentor_id as by_ from club_assignments a join cf_problems p on p.key=a.problem_key where a.student_id=$1
        union all select 'contest:'||id,'contest',club_id,title,created_at,created_by from club_contests where starts_at+duration_minutes*interval '1 minute'>now()
        union all select 'event:'||id,'event',club_id,title,created_at,created_by from club_events where ends_at>now()
        union all select 'link:'||id,'link',club_id,title,created_at,created_by from club_links) x join mine on mine.club_id=x.club_id
      where x.at_>=mine.joined_at and x.at_>now()-make_interval(days => $2) and x.by_ is distinct from $1 order by x.at_ desc,x.id limit $3`, [userId, HOME_LIMITS.newsDays, HOME_LIMITS.news]);
    return rows;
  }

  async function wins(userId: number): Promise<HomeWin[]> {
    const { rows: [hardest] } = await pool.query<{ name: string; problemKey: string; rating: number; at: string }>(`select q.name,f.problem_key as "problemKey",q.rating,f.at_ as at
      from (select s.problem_key,min(s.created_at) as at_ from user_cf_submissions s join user_cf_profiles p on p.id=s.profile_id and p.active
        where p.user_id=$1 and s.verdict='OK' and s.problem_key is not null group by s.problem_key) f join cf_problems q on q.key=f.problem_key
      where f.at_>now()-make_interval(days => $2) and q.rating is not null and q.contest_id is not null order by q.rating desc,f.at_ desc limit 1`, [userId, HOME_LIMITS.winDays]);
    // A new best needs an earlier rating to beat, so a first contest is not called a record.
    const { rows: [best] } = await pool.query<{ rating: number; contest: string; at: string }>(`with r as (select c.new_rating as rating,c.contest_name as contest,c.rating_update_at as at_,
        max(c.new_rating) over (order by c.rating_update_at,c.contest_id rows between unbounded preceding and 1 preceding) as before
        from user_cf_rating_changes c join user_cf_profiles p on p.id=c.profile_id and p.active where p.user_id=$1)
      select rating,contest,at_ as at from r where rating>before and at_>now()-make_interval(days => $2) order by at_ desc limit 1`, [userId, HOME_LIMITS.winDays]);
    const [sheet] = await sheets.finished(userId, HOME_LIMITS.winDays);
    return [...(best ? [{ kind: "rating" as const, ...best }] : []), ...(hardest ? [{ kind: "hardest" as const, ...hardest }] : []), ...(sheet ? [{ kind: "sheet" as const, ...sheet }] : [])];
  }

  async function read(userId: number, timeZone?: string): Promise<HomeFeed> {
    const [next, open, [week, previousWeek], clubNews, recentWins, stats] = await Promise.all([contests(userId), unfinished(userId), weeks(userId, timeZone), news(userId), wins(userId),
      practiceStats(pool, id => sheets.consistency(id), [userId])]);
    const { activeDays30, streak, tags30 } = stats.get(userId)!;
    return { ...next, practice: { activeDays30, streak, tags30 }, unfinished: open, week, previousWeek, news: clubNews, wins: recentWins };
  }
  return { read };
}
export type HomeService = ReturnType<typeof createHomeService>;
