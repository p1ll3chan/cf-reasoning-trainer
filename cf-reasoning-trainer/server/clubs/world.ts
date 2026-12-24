// U5 club world: chat, the consistency leaderboard, Blitz 1v1 races and club contests.
// Every function takes a Membership from access.ts. Results come from Codeforces verdicts after a sync:
// this is not a judge (AGENTS.md), and nothing here is visible outside the club.
import type { Pool } from "pg";
import { missingProblemMessage, type FetchLatestProblems } from "../codeforces/catalog";
import { HttpError } from "../http";
import type { Membership } from "./access";
import { allows } from "./access";
import { consistencyScore, standings } from "../../shared/practice";
import { parseCodeforcesProblem } from "../../shared/sheets";

type Consistency = (userId: number) => Promise<{ streak: number; heatmap: Array<{ day: string; count: number }> }>;
type SyncUser = (userId: number) => Promise<void>;

export function createClubWorld(pool: Pool, deps: { consistency: Consistency; syncUser: SyncUser; fetchLatestProblems: FetchLatestProblems; now?: () => Date }) {
  const now = deps.now ?? (() => new Date());

  // ---- chat --------------------------------------------------------------------------
  async function messages(m: Membership, afterId = 0) {
    const { rows } = await pool.query(`select * from (select msg.id,msg.body,msg.created_at as "createdAt",msg.user_id as "userId",coalesce(u.name,'Former member') as name,
        cm.role, msg.user_id=$2 as mine from club_messages msg left join users u on u.id=msg.user_id
        left join club_memberships cm on cm.club_id=msg.club_id and cm.user_id=msg.user_id
        where msg.club_id=$1 and msg.id>$3 order by msg.id desc limit 100) t order by id`, [m.clubId, m.userId, afterId]);
    return rows;
  }
  async function post(m: Membership, body: string) {
    const { rows: [row] } = await pool.query("insert into club_messages(club_id,user_id,body) values($1,$2,$3) returning id", [m.clubId, m.userId, body]);
    return row;
  }

  // ---- leaderboard (opt-in, consistency not rating) -------------------------------------
  async function leaderboard(m: Membership) {
    const { rows: members } = await pool.query<{ userId: number; name: string; role: string; on: boolean; handle: string | null }>(
      `select cm.user_id as "userId",u.name,cm.role,cm.on_leaderboard as on,p.handle from club_memberships cm join users u on u.id=cm.user_id
       left join user_cf_profiles p on p.user_id=cm.user_id and p.active where cm.club_id=$1`, [m.clubId]);
    const shown = members.filter(x => x.on);
    const { rows: stats } = await pool.query<{ userId: number; solved30: number; tags30: number; tags: string[] | null }>(
      `with firsts as (select p.user_id,s.problem_key,min(s.created_at) as at_ from user_cf_submissions s join user_cf_profiles p on p.id=s.profile_id and p.active
         where s.verdict='OK' and p.user_id = any($1::int[]) group by 1,2)
       select f.user_id as "userId",count(distinct f.problem_key)::int as solved30,count(distinct t)::int as tags30,array_agg(distinct t) filter (where t is not null) as tags
       from firsts f left join cf_problems cp on cp.key=f.problem_key left join lateral unnest(cp.tags) t on t<>'*special'
       where f.at_ >= now()-interval '30 days' group by 1`, [shown.map(x => x.userId)]);
    const rows = await Promise.all(shown.map(async x => {
      const c = await deps.consistency(x.userId);
      const activeDays30 = c.heatmap.slice(-30).filter(d => d.count > 0).length;
      const s = stats.find(r => r.userId === x.userId);
      return { userId: x.userId, name: x.name, handle: x.handle, role: x.role, me: x.userId === m.userId, streak: c.streak, activeDays30,
        solved30: s?.solved30 ?? 0, tags30: s?.tags30 ?? 0, topTags: (s?.tags ?? []).slice(0, 5),
        score: consistencyScore(activeDays30, c.streak, s?.tags30 ?? 0) };
    }));
    rows.sort((a, b) => b.score - a.score || b.streak - a.streak || a.name.localeCompare(b.name));
    return { me: { on: members.find(x => x.userId === m.userId)?.on ?? false }, hidden: members.length - shown.length, rows };
  }
  async function setLeaderboard(m: Membership, on: boolean) {
    await pool.query("update club_memberships set on_leaderboard=$3 where club_id=$1 and user_id=$2", [m.clubId, m.userId, on]);
    return { on };
  }

  // ---- Blitz 1v1 ---------------------------------------------------------------------
  /** Members who opted in to being seen, so they can be challenged (not the full roster). */
  async function players(m: Membership) {
    const { rows } = await pool.query(`select cm.user_id as "userId",u.name,p.handle,p.rating from club_memberships cm join users u on u.id=cm.user_id
      left join user_cf_profiles p on p.user_id=cm.user_id and p.active where cm.club_id=$1 and cm.on_leaderboard and cm.user_id<>$2 order by u.name`, [m.clubId, m.userId]);
    return rows;
  }
  async function blitzList(m: Membership) {
    await expireBlitz(m.clubId);
    const { rows } = await pool.query(`select b.id,b.rating,b.minutes,b.status,b.problem_key as "problemKey",b.started_at as "startedAt",b.ends_at as "endsAt",
        b.challenger_id as "challengerId",b.opponent_id as "opponentId",b.winner_id as "winnerId",b.created_at as "createdAt",
        ch.name as "challengerName",op.name as "opponentName",cp.name as "problemName",cp.url as "problemUrl"
      from blitz_matches b join users ch on ch.id=b.challenger_id join users op on op.id=b.opponent_id left join cf_problems cp on cp.key=b.problem_key
      where b.club_id=$1 order by b.id desc limit 30`, [m.clubId]);
    // The problem stays hidden from both players until the race starts.
    return rows.map(r => r.status === "pending" ? { ...r, problemKey: null, problemName: null, problemUrl: null } : r);
  }
  async function expireBlitz(clubId: number) {
    await pool.query("update blitz_matches set status='cancelled' where club_id=$1 and status='pending' and created_at < now()-interval '1 day'", [clubId]);
  }
  async function challenge(m: Membership, input: { opponentId: number; rating: number; minutes: number }) {
    if (input.opponentId === m.userId) throw new HttpError(400, "Pick someone else to race");
    // Only members who chose to be visible (the leaderboard opt-in) can be challenged.
    const { rows: [opponent] } = await pool.query("select 1 from club_memberships where club_id=$1 and user_id=$2 and on_leaderboard", [m.clubId, input.opponentId]);
    if (!opponent) throw new HttpError(404, "That member isn't taking challenges");
    const { rows: [open] } = await pool.query(`select 1 from blitz_matches where club_id=$1 and status in ('pending','active')
      and ((challenger_id=$2 and opponent_id=$3) or (challenger_id=$3 and opponent_id=$2))`, [m.clubId, m.userId, input.opponentId]);
    if (open) throw new HttpError(409, "You already have an open race with this member");
    const { rows: [row] } = await pool.query("insert into blitz_matches(club_id,challenger_id,opponent_id,rating,minutes) values($1,$2,$3,$4,$5) returning id",
      [m.clubId, m.userId, input.opponentId, input.rating, input.minutes]);
    return row;
  }
  async function answer(m: Membership, id: number, accept: boolean) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const { rows: [match] } = await client.query("select * from blitz_matches where id=$1 and club_id=$2 for update", [id, m.clubId]);
      if (!match) throw new HttpError(404, "Race not found");
      if (match.status !== "pending") throw new HttpError(409, "This race has already been answered");
      if (!accept) {
        if (match.opponent_id !== m.userId && match.challenger_id !== m.userId) throw new HttpError(403, "Only the two players can cancel this race");
        await client.query("update blitz_matches set status=$2 where id=$1", [id, match.opponent_id === m.userId ? "declined" : "cancelled"]);
      } else {
        if (match.opponent_id !== m.userId) throw new HttpError(403, "Only the challenged member can accept");
        // A problem in the problemset at the chosen rating that neither player has solved or tried.
        const { rows: [problem] } = await client.query<{ key: string }>(`select p.key from cf_problems p where p.in_problemset and p.rating=$1
            and not exists(select 1 from user_cf_submissions s join user_cf_profiles pr on pr.id=s.profile_id and pr.active where pr.user_id in ($2,$3) and s.problem_key=p.key)
          order by random() limit 1`, [match.rating, match.challenger_id, match.opponent_id]);
        if (!problem) throw new HttpError(409, "No fresh problem at that rating for both of you. Try another rating.");
        const start = now();
        await client.query("update blitz_matches set status='active',problem_key=$2,started_at=$3,ends_at=$4 where id=$1",
          [id, problem.key, start, new Date(start.getTime() + match.minutes * 60_000)]);
      }
      await client.query("commit");
    } catch (error) { await client.query("rollback"); throw error; } finally { client.release(); }
    return { ok: true };
  }
  /** Syncs both players from Codeforces, then the first accepted submission inside the window wins. */
  async function check(m: Membership, id: number) {
    const { rows: [match] } = await pool.query("select * from blitz_matches where id=$1 and club_id=$2", [id, m.clubId]);
    if (!match) throw new HttpError(404, "Race not found");
    if (match.status !== "active") return { status: match.status, winnerId: match.winner_id };
    const failures: string[] = [];
    for (const userId of [match.challenger_id, match.opponent_id]) {
      try { await deps.syncUser(userId); } catch { failures.push(String(userId)); }
    }
    const { rows: [first] } = await pool.query<{ user_id: number }>(`select p.user_id from user_cf_submissions s join user_cf_profiles p on p.id=s.profile_id and p.active
      where p.user_id in ($1,$2) and s.problem_key=$3 and s.verdict='OK' and s.created_at between $4 and $5 order by s.created_at,s.submission_id limit 1`,
      [match.challenger_id, match.opponent_id, match.problem_key, match.started_at, match.ends_at]);
    if (first) await pool.query("update blitz_matches set status='finished',winner_id=$2 where id=$1 and status='active'", [id, first.user_id]);
    else if (now() > new Date(match.ends_at) && !failures.length) await pool.query("update blitz_matches set status='finished' where id=$1 and status='active'", [id]);
    const { rows: [after] } = await pool.query("select status,winner_id from blitz_matches where id=$1", [id]);
    return { status: after.status, winnerId: after.winner_id, syncFailed: failures.length > 0 };
  }

  // ---- contests ----------------------------------------------------------------------
  async function contests(m: Membership) {
    const { rows } = await pool.query(`select c.id,c.title,c.starts_at as "startsAt",c.duration_minutes as "durationMinutes",jsonb_array_length(c.problem_keys)::int as problems,
      u.name as "createdBy" from club_contests c left join users u on u.id=c.created_by where c.club_id=$1 order by c.starts_at desc limit 50`, [m.clubId]);
    return { canCreate: allows(m.role, "assign"), contests: rows };
  }
  async function createContest(m: Membership, input: { title: string; startsAt: string; durationMinutes: number; problems: string[] }) {
    if (!allows(m.role, "assign")) throw new HttpError(403, "Only mentors and owners can create contests");
    const wanted = new Map<string, string>();
    for (const raw of input.problems) {
      const ref = parseCodeforcesProblem(raw);
      if (!ref) throw new HttpError(400, `"${raw.slice(0, 40)}" isn't a Codeforces problem link or code like 1850C`);
      wanted.set(`c:${ref.contestId}:${ref.index}`, `${ref.contestId}${ref.index}`);
    }
    const keys = [...wanted.keys()];
    const findMissing = async () => {
      const { rows } = await pool.query<{ key: string }>("select key from cf_problems where key=any($1::text[])", [keys]);
      return keys.filter(key => !rows.some(r => r.key === key));
    };
    let missing = await findMissing();
    if (missing.length) {
      const current = await deps.fetchLatestProblems();
      missing = await findMissing();
      if (missing.length) throw new HttpError(400, missingProblemMessage(missing.map(key => wanted.get(key)).join(", "), current));
    }
    const { rows: [row] } = await pool.query("insert into club_contests(club_id,created_by,title,starts_at,duration_minutes,problem_keys) values($1,$2,$3,$4,$5,$6::jsonb) returning id",
      [m.clubId, m.userId, input.title, input.startsAt, input.durationMinutes, JSON.stringify(keys)]);
    return row;
  }
  async function contest(m: Membership, id: number, refresh = false) {
    const { rows: [c] } = await pool.query<{ id: number; title: string; starts_at: Date; duration_minutes: number; problem_keys: string[] }>(
      "select id,title,starts_at,duration_minutes,problem_keys from club_contests where id=$1 and club_id=$2", [id, m.clubId]);
    if (!c) throw new HttpError(404, "Contest not found");
    const started = now() >= c.starts_at;
    if (refresh && started) { try { await deps.syncUser(m.userId); } catch { /* standings still show the last sync */ } }
    const { rows: problems } = await pool.query<{ key: string; name: string; url: string | null; rating: number | null }>(
      "select key,name,url,rating from cf_problems where key = any($1::text[])", [c.problem_keys]);
    const ordered = c.problem_keys.map((key, i) => ({ key, letter: String.fromCharCode(65 + i), ...problems.find(p => p.key === key) }));
    const { rows: members } = await pool.query<{ userId: number; name: string; handle: string | null }>(`select cm.user_id as "userId",u.name,p.handle from club_memberships cm
      join users u on u.id=cm.user_id left join user_cf_profiles p on p.user_id=cm.user_id and p.active where cm.club_id=$1`, [m.clubId]);
    const { rows: subs } = await pool.query<{ userId: number; problemKey: string; verdict: string | null; createdAt: Date }>(
      `select p.user_id as "userId",s.problem_key as "problemKey",s.verdict,s.created_at as "createdAt" from user_cf_submissions s
       join user_cf_profiles p on p.id=s.profile_id and p.active join club_memberships cm on cm.user_id=p.user_id and cm.club_id=$1
       where s.problem_key = any($2::text[]) and s.created_at >= $3 and s.created_at < $3 + ($4 || ' minutes')::interval`,
      [m.clubId, c.problem_keys, c.starts_at, String(c.duration_minutes)]);
    const table = standings(members, c.problem_keys, c.starts_at, c.duration_minutes, subs).filter(r => r.cells.some(x => x.solvedAtMinute !== null || x.wrongBefore > 0));
    return { id: c.id, title: c.title, startsAt: c.starts_at, durationMinutes: c.duration_minutes, started,
      // Problems stay hidden until the start so no one gets a head start.
      problems: started ? ordered : ordered.map(p => ({ key: "", letter: p.letter })), standings: started ? table : [] };
  }

  return { messages, post, leaderboard, setLeaderboard, players, blitzList, challenge, answer, check, contests, createContest, contest };
}
export type ClubWorld = ReturnType<typeof createClubWorld>;
