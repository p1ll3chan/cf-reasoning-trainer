// C1 club service (docs/CLUB_PLATFORM_PLAN.md D9-D32). Every function that touches club
// data takes a Membership from access.ts. Other members are exposed only as id, username
// and display name (D15); a user's own Codeforces and training data is never written here.
import { missingProblemMessage, type FetchLatestProblems } from "../codeforces/catalog";
import { createHash, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { HttpError } from "../http";
import { allows, requireMembership, requireStudentOf, type ClubAction, type Membership } from "./access";
import { CLUB_LIMITS, INVITE_ALPHABET, INVITE_LENGTH, formatInviteCode, parseProblemRef, type ClubRole } from "../../shared/clubs";
import type { z } from "zod";
import type { assignmentInput } from "../../shared/clubs";

const hashCode = (code: string) => createHash("sha256").update(code).digest("hex");
function newInviteCode() {
  // The alphabet has 31 symbols; bytes >= 248 (31 x 8) are rejected so every symbol is equally likely.
  let code = "";
  while (code.length < INVITE_LENGTH) for (const byte of randomBytes(32)) {
    if (byte < 248 && code.length < INVITE_LENGTH) code += INVITE_ALPHABET[byte % INVITE_ALPHABET.length];
  }
  return code;
}

export function createClubService(pool: Pool, fetchLatestProblems: FetchLatestProblems) {
  async function tx<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try { await client.query("begin"); const result = await work(client); await client.query("commit"); return result; }
    catch (error) { await client.query("rollback").catch(() => undefined); throw error; }
    finally { client.release(); }
  }
  // Serializes every membership change in one club (D11 race, outside-voice O9).
  const lockClub = async (client: PoolClient, clubId: number) => {
    const { rows } = await client.query("select id from clubs where id=$1 for update", [clubId]);
    if (!rows.length) throw new HttpError(404, "Club not found");
  };
  // The actor's role is re-read inside the transaction, after the club lock, so a member
  // demoted a moment ago can't act on their old role (race found by tests/clubs.test.ts).
  const recheck = async (client: PoolClient, m: Membership, action: ClubAction) => {
    const { rows: [me] } = await client.query<{ role: ClubRole }>("select role from club_memberships where club_id=$1 and user_id=$2", [m.clubId, m.userId]);
    if (!me) throw new HttpError(404, "Club not found");
    if (!allows(me.role, action)) throw new HttpError(403, "Your role in this club can't do that");
    return me.role;
  };
  const ownerCount = async (client: PoolClient, clubId: number) =>
    Number((await client.query("select count(*)::int as n from club_memberships where club_id=$1 and role='owner'", [clubId])).rows[0].n);

  // ---- clubs -------------------------------------------------------------------------
  async function myClubs(userId: number) {
    const { rows } = await pool.query(`select c.id,c.name,m.role,m.is_lead as lead,(select count(*)::int from club_memberships x where x.club_id=c.id) as "memberCount"
      from club_memberships m join clubs c on c.id=m.club_id where m.user_id=$1 order by c.name,c.id`, [userId]);
    return rows as Array<{ id: number; name: string; role: ClubRole; lead: boolean; memberCount: number }>;
  }
  async function createClub(userId: number, name: string) {
    return tx(async client => {
      // One user's creations are serialized so the D19 limit cannot be raced.
      const { rows: [me] } = await client.query<{ account_type: string }>("select account_type from users where id=$1 for update", [userId]);
      // C7 D59: clubs are run by faculty accounts. Students join with a code instead.
      if (me?.account_type !== "faculty") throw new HttpError(403, "Only faculty accounts can create clubs. Join your club with its invite code instead.");
      const owned = Number((await client.query("select count(*)::int as n from club_memberships where user_id=$1 and role='owner'", [userId])).rows[0].n);
      if (owned >= CLUB_LIMITS.ownedClubs) throw new HttpError(409, `You already own ${CLUB_LIMITS.ownedClubs} clubs, the most allowed.`);
      const { rows: [club] } = await client.query<{ id: number }>("insert into clubs(name) values($1) returning id", [name]);
      await client.query("insert into club_memberships(club_id,user_id,role) values($1,$2,'owner')", [club.id, userId]);
      return { id: club.id };
    });
  }
  async function clubDetail(m: Membership) {
    const { rows: [club] } = await pool.query(`select c.id,c.name,(select count(*)::int from club_memberships x where x.club_id=c.id) as "memberCount",
      (select count(*)::int from club_memberships x where x.club_id=c.id and x.role='student') as "studentCount",
      (select count(*)::int from club_memberships x where x.club_id=c.id and x.role='owner') as "ownerCount"
      from clubs c where c.id=$1`, [m.clubId]);
    return { ...club, role: m.role, lead: m.lead, limits: CLUB_LIMITS };
  }
  async function deleteClub(m: Membership, confirmName: string) {
    return tx(async client => {
      await lockClub(client, m.clubId);
      await recheck(client, m, "deleteClub");
      const { rows: [club] } = await client.query<{ name: string }>("select name from clubs where id=$1", [m.clubId]);
      if (confirmName.trim() !== club.name) throw new HttpError(400, "Type the club's name exactly to delete it");
      await client.query("delete from clubs where id=$1", [m.clubId]);   // cascades all club rows (D18)
      return { deleted: true };
    });
  }

  // ---- members, roles, leaving ----------------------------------------------------------
  async function members(m: Membership) {
    const { rows } = await pool.query(`select u.id as "userId",u.username,u.name,cm.role,cm.is_lead as lead,cm.joined_at as "joinedAt",p.rating
      from club_memberships cm join users u on u.id=cm.user_id
      left join user_cf_profiles p on p.user_id=u.id and p.active
      where cm.club_id=$1 order by case cm.role when 'owner' then 0 when 'mentor' then 1 else 2 end,u.name,u.id`, [m.clubId]);
    return rows;
  }
  async function changeRole(m: Membership, targetId: number, role: ClubRole) {
    return tx(async client => {
      await lockClub(client, m.clubId);
      await recheck(client, m, "changeRole");
      const { rows: [target] } = await client.query<{ role: ClubRole; account_type: string }>(`select cm.role,u.account_type from club_memberships cm
        join users u on u.id=cm.user_id where cm.club_id=$1 and cm.user_id=$2`, [m.clubId, targetId]);
      if (!target) throw new HttpError(404, "Member not found");
      // C7 D60: staff roles belong to faculty accounts, the student role to student accounts.
      if (role !== "student" && target.account_type !== "faculty") throw new HttpError(409, "Only faculty accounts can be mentors or owners. Make this student club lead instead.");
      if (role === "student" && target.account_type === "faculty") throw new HttpError(409, "A faculty account can be a mentor or an owner, not a student.");
      // D11: the last owner cannot be demoted; count after the club row is locked.
      if (target.role === "owner" && role !== "owner" && await ownerCount(client, m.clubId) <= 1)
        throw new HttpError(409, "Make another member owner first, or delete the club");
      await client.query("update club_memberships set role=$3::varchar, is_lead=(is_lead and $3::varchar='student') where club_id=$1 and user_id=$2", [m.clubId, targetId, role]);
      return { userId: targetId, role };
    });
  }
  /** C7 D61: owners and mentors make a current student club lead, or undo it. */
  async function setLead(m: Membership, targetId: number, lead: boolean) {
    return tx(async client => {
      await lockClub(client, m.clubId);
      await recheck(client, m, "setLead");
      const { rowCount } = await client.query("update club_memberships set is_lead=$3 where club_id=$1 and user_id=$2 and role='student'", [m.clubId, targetId, lead]);
      if (!rowCount) throw new HttpError(404, "This student is no longer in the club.");
      return { userId: targetId, lead };
    });
  }
  async function removeMember(m: Membership, targetId: number) {
    return tx(async client => {
      await lockClub(client, m.clubId);
      const { rows: [target] } = await client.query<{ role: ClubRole }>("select role from club_memberships where club_id=$1 and user_id=$2", [m.clubId, targetId]);
      if (!target) throw new HttpError(404, "Member not found");
      if (targetId === m.userId) throw new HttpError(400, "Use Leave club to remove yourself");
      const actorRole = await recheck(client, m, "removeStudent");
      if (target.role !== "student" && !allows(actorRole, "removeStaff")) throw new HttpError(403, "Only an owner can remove a mentor or an owner");
      if (target.role === "owner" && await ownerCount(client, m.clubId) <= 1) throw new HttpError(409, "A club must keep an owner");
      await client.query("delete from club_memberships where club_id=$1 and user_id=$2", [m.clubId, targetId]);
      return { removed: targetId };
    });
  }
  async function leave(m: Membership) {
    return tx(async client => {
      await lockClub(client, m.clubId);
      const { rows: [me] } = await client.query<{ role: ClubRole }>("select role from club_memberships where club_id=$1 and user_id=$2", [m.clubId, m.userId]);
      if (!me) throw new HttpError(404, "Club not found");
      if (me.role === "owner" && await ownerCount(client, m.clubId) <= 1) throw new HttpError(409, "Make another member owner first, or delete the club");
      await client.query("delete from club_memberships where club_id=$1 and user_id=$2", [m.clubId, m.userId]);
      return { left: m.clubId };
    });
  }

  // ---- invite codes (D10, D13, D28) ------------------------------------------------------
  const activeInvite = "revoked_at is null and (expires_at is null or expires_at > now())";
  async function listInvites(m: Membership) {
    const { rows } = await pool.query(`select i.id,i.role,i.created_at as "createdAt",i.expires_at as "expiresAt",i.revoked_at as "revokedAt",
      u.name as "createdByName",(i.${activeInvite}) as active
      from club_invites i left join users u on u.id=i.created_by where i.club_id=$1 order by i.created_at desc,i.id desc limit 100`, [m.clubId]);
    return { invites: rows, active: rows.filter(r => r.active).length, limit: CLUB_LIMITS.activeCodes };
  }
  async function createInvite(m: Membership, expiresInDays?: number, role: "student" | "mentor" = "student") {
    return tx(async client => {
      await lockClub(client, m.clubId);
      await recheck(client, m, "manageInvites");
      const active = Number((await client.query(`select count(*)::int as n from club_invites where club_id=$1 and ${activeInvite}`, [m.clubId])).rows[0].n);
      if (active >= CLUB_LIMITS.activeCodes) throw new HttpError(409, `${CLUB_LIMITS.activeCodes} active codes: revoke one first`);
      const code = newInviteCode();
      const { rows: [row] } = await client.query<{ id: number }>(`insert into club_invites(club_id,code_hash,created_by,role,expires_at)
        values($1,$2,$3,$4,${expiresInDays ? "now() + ($5::int * interval '1 day')" : "null"}) returning id`,
        expiresInDays ? [m.clubId, hashCode(code), m.userId, role, expiresInDays] : [m.clubId, hashCode(code), m.userId, role]);
      // The only time the plain code exists outside the requester's screen (D28).
      return { id: row.id, role, code: formatInviteCode(code) };
    });
  }
  async function revokeInvite(m: Membership, inviteId: number) {
    const { rowCount } = await pool.query(`update club_invites set revoked_at=now() where id=$1 and club_id=$2 and revoked_at is null
      and exists(select 1 from club_memberships where club_id=$2 and user_id=$3 and role='owner')`, [inviteId, m.clubId, m.userId]);
    if (!rowCount) throw new HttpError(404, "Code not found or already revoked");
    return { revoked: inviteId };
  }
  // Student codes grant the student role (D10); C7 D60 mentor codes grant mentor, to faculty accounts only. Messages follow D22.
  async function findInvite(db: Pool | PoolClient, code: string) {
    const { rows: [invite] } = await db.query<{ club_id: number; usable: boolean; name: string; role: "student" | "mentor" }>(
      `select i.club_id,i.role,(i.${activeInvite}) as usable,c.name from club_invites i join clubs c on c.id=i.club_id where i.code_hash=$1`, [hashCode(code)]);
    if (!invite) throw new HttpError(404, "We don't recognise that code. Check it and try again.");
    if (!invite.usable) throw new HttpError(410, "This code no longer works. Ask your club owner for a new one.");
    return invite;
  }
  async function accountFits(db: Pool | PoolClient, userId: number, role: "student" | "mentor") {
    const { rows: [u] } = await db.query<{ account_type: string }>("select account_type from users where id=$1", [userId]);
    if (role === "mentor" && u?.account_type !== "faculty") throw new HttpError(403, "This is a mentor code. Mentors use a faculty account.");
    if (role === "student" && u?.account_type === "faculty") throw new HttpError(403, "This is a student code. Ask the club owner for a mentor code.");
  }
  async function previewJoin(userId: number, code: string) {
    const invite = await findInvite(pool, code);
    const { rows: [counts] } = await pool.query(`select count(*) filter (where role in ('mentor','owner'))::int as "mentorCount",
      bool_or(user_id=$2) as "alreadyMember" from club_memberships where club_id=$1`, [invite.club_id, userId]);
    await accountFits(pool, userId, invite.role);
    return { clubId: invite.club_id, clubName: invite.name, role: invite.role, mentorCount: counts.mentorCount, alreadyMember: Boolean(counts.alreadyMember) };
  }
  async function join(userId: number, code: string) {
    return tx(async client => {
      const invite = await findInvite(client, code);
      await lockClub(client, invite.club_id);
      const { rows: [existing] } = await client.query("select role from club_memberships where club_id=$1 and user_id=$2", [invite.club_id, userId]);
      if (existing) return { clubId: invite.club_id, joined: false };
      const count = Number((await client.query("select count(*)::int as n from club_memberships where club_id=$1", [invite.club_id])).rows[0].n);
      if (count >= CLUB_LIMITS.members) throw new HttpError(409, `This club is full (${CLUB_LIMITS.members} members). Ask your club owner.`);
      await accountFits(client, userId, invite.role);
      await client.query("insert into club_memberships(club_id,user_id,role) values($1,$2,$3)", [invite.club_id, userId, invite.role]);
      return { clubId: invite.club_id, joined: true };
    });
  }

  // ---- students and the D14 summary ------------------------------------------------------
  // "Done" = ticked by the student, or an accepted submission for the problem is imported (D17).
  const doneSql = (a: string) => `(${a}.done_at is not null or exists(select 1 from user_cf_submissions s join user_cf_profiles p on p.id=s.profile_id
    where p.user_id=${a}.student_id and p.active and s.problem_key=${a}.problem_key and s.verdict='OK'))`;
  async function students(m: Membership) {
    const { rows } = await pool.query(`select u.id as "userId",u.username,u.name,cm.is_lead as lead,p.rating,p.handle is not null as "hasHandle",
      count(a.id) filter (where not ${doneSql("a")})::int as open,
      count(a.id) filter (where not ${doneSql("a")} and a.due_on < current_date)::int as overdue
      from club_memberships cm join users u on u.id=cm.user_id left join user_cf_profiles p on p.user_id=u.id and p.active
      left join club_assignments a on a.club_id=cm.club_id and a.student_id=u.id
      where cm.club_id=$1 and cm.role='student' group by u.id,u.username,u.name,cm.is_lead,p.rating,p.handle
      order by overdue desc,open desc,u.name,u.id`, [m.clubId]);
    return rows;
  }
  async function studentSummary(m: Membership, studentId: number) {
    await requireStudentOf(pool, m, studentId);
    const { rows: [user] } = await pool.query(`select u.id as "userId",u.username,u.name,p.id as "profileId",p.handle,p.rating,p.max_rating as "maxRating",
      p.last_synced_at as "lastSyncedAt" from users u left join user_cf_profiles p on p.user_id=u.id and p.active where u.id=$1`, [studentId]);
    const profileId = user.profileId as number | null;
    const history = profileId ? (await pool.query(`select contest_name as "contestName",new_rating as rating,rating_update_at as at
      from user_cf_rating_changes where profile_id=$1 order by rating_update_at`, [profileId])).rows : [];
    const recent = profileId ? (await pool.query(`select s.problem_key as "problemKey",coalesce(cp.name,s.problem_name) as "problemName",
      coalesce(cp.rating,s.problem_rating) as "problemRating",s.verdict,s.created_at as at from user_cf_submissions s left join cf_problems cp on cp.key=s.problem_key
      where s.profile_id=$1 order by s.created_at desc,s.submission_id desc limit 20`, [profileId])).rows : [];
    const { profileId: _hidden, ...student } = user;
    // C7 D63: the profile page adds per-topic results, assignment totals and shared-sheet progress, all from data
    // the sharing page already lists as shared with mentors. No skill model, plan or streak.
    const topics = profileId ? (await pool.query<{ tag: string; tried: number; solved: number }>(`select t.tag,count(distinct s.problem_key)::int as tried,
        count(distinct s.problem_key) filter (where s.verdict='OK')::int as solved
      from user_cf_submissions s join cf_problems cp on cp.key=s.problem_key cross join lateral unnest(cp.tags) as t(tag)
      where s.profile_id=$1 and s.created_at >= now()-interval '180 days' and t.tag not like '*%'
      group by 1 order by tried desc,t.tag limit 16`, [profileId])).rows : [];
    const { rows: [work] } = await pool.query<{ total: number; done: number; overdue: number }>(`select count(*)::int as total,
      count(*) filter (where ${doneSql("a")})::int as done, count(*) filter (where not ${doneSql("a")} and a.due_on < current_date)::int as overdue
      from club_assignments a where a.club_id=$1 and a.student_id=$2`, [m.clubId, studentId]);
    const { rows: sheets } = await pool.query<{ id: number; title: string; total: number; done: number }>(`select sh.id,sh.title,
        count(i.id)::int as total, count(c.item_id)::int as done
      from sheets sh join sheet_clubs sc on sc.sheet_id=sh.id join club_memberships staff on staff.club_id=sc.club_id and staff.user_id=sh.owner_id and staff.role in ('owner','mentor')
      left join sheet_items i on i.sheet_id=sh.id left join sheet_item_checks c on c.item_id=i.id and c.user_id=$2
      where sc.club_id=$1 group by sh.id,sh.title order by sh.title,sh.id`, [m.clubId, studentId]);
    const { rows: [member] } = await pool.query<{ lead: boolean; joinedAt: Date }>(`select is_lead as lead,joined_at as "joinedAt" from club_memberships
      where club_id=$1 and user_id=$2`, [m.clubId, studentId]);
    const solved180 = profileId ? Number((await pool.query(`select count(distinct problem_key)::int as n from user_cf_submissions
      where profile_id=$1 and verdict='OK' and created_at >= now()-interval '180 days'`, [profileId])).rows[0].n) : 0;
    return { student: { ...student, ...member }, ratingHistory: history, recentSubmissions: recent, topics, solved180, assignments: work, sheets };
  }

  // ---- C7 D62 lead activity: who is practising, without anyone's details -------------------------
  // For owners, mentors and club leads. Per student: active days and solved problems this week, assignment
  // completion and shared-sheet ticks. No rating, handle, submission list, verdicts or coach requests.
  async function activity(m: Membership, timeZone: string) {
    const { rows } = await pool.query(`with st as (select u.id,u.name,u.username,cm.is_lead,p.id as pid from club_memberships cm join users u on u.id=cm.user_id
        left join user_cf_profiles p on p.user_id=u.id and p.active where cm.club_id=$1 and cm.role='student'),
      cf as (select f.profile_id,(f.at_ at time zone $2)::date as day,f.problem_key from (select s.profile_id,s.problem_key,min(s.created_at) as at_
        from user_cf_submissions s where s.profile_id in (select pid from st where pid is not null) and s.verdict='OK' and s.problem_key is not null
        group by 1,2) f where f.at_ >= now()-interval '8 days'),
      ticks as (select c.user_id,(c.checked_at at time zone $2)::date as day from sheet_item_checks c join sheet_items i on i.id=c.item_id join sheets sh on sh.id=i.sheet_id
        join sheet_clubs sc on sc.sheet_id=sh.id join club_memberships staff on staff.club_id=sc.club_id and staff.user_id=sh.owner_id and staff.role in ('owner','mentor')
        where sc.club_id=$1 and c.checked_at >= now()-interval '8 days')
      select st.id as "userId",st.name,st.username,st.is_lead as lead,
        (select count(distinct d) from (select day as d from cf where profile_id=st.pid union select day from ticks where user_id=st.id) x
          where d > (now() at time zone $2)::date - 7)::int as "activeDays7",
        (select count(distinct problem_key) from cf where profile_id=st.pid and day > (now() at time zone $2)::date - 7)::int as "solved7",
        (select count(*) from ticks where user_id=st.id and day > (now() at time zone $2)::date - 7)::int as "sheetTicks7",
        (select count(*) from club_assignments a where a.club_id=$1 and a.student_id=st.id)::int as "assignmentsTotal",
        (select count(*) from club_assignments a where a.club_id=$1 and a.student_id=st.id and ${doneSql("a")})::int as "assignmentsDone"
      from st order by "activeDays7" desc,"solved7" desc,st.name,st.id`, [m.clubId, timeZone]);
    return { timeZone, students: rows, totals: {
      students: rows.length, activeThisWeek: rows.filter(r => r.activeDays7 > 0).length,
      solved7: rows.reduce((n, r) => n + r.solved7, 0) } };
  }

  // ---- C5 mentor home: the club today --------------------------------------------------------
  // Built only from what the sharing page lists as shared with mentors: Codeforces rating, rating history and
  // submissions, club assignments, and progress on sheets shared with this club. The private practice streak
  // (D41/R22: it counts personal sheets) and the daily plan (R7) are never read here. Days follow the viewer's zone.
  async function overview(m: Membership, timeZone: string) {
    const { rows: [{ today }] } = await pool.query<{ today: string }>("select to_char((now() at time zone $1)::date,'YYYY-MM-DD') as today", [timeZone]);
    const { rows: students } = await pool.query<{ userId: number; username: string; name: string; handle: string | null; rating: number | null;
      profileId: number | null; open: number; overdue: number; lead: boolean }>(`select u.id as "userId",u.username,u.name,cm.is_lead as lead,p.handle,p.rating,p.id as "profileId",
      count(a.id) filter (where not ${doneSql("a")})::int as open,
      count(a.id) filter (where not ${doneSql("a")} and a.due_on < (now() at time zone $2)::date)::int as overdue
      from club_memberships cm join users u on u.id=cm.user_id left join user_cf_profiles p on p.user_id=u.id and p.active
      left join club_assignments a on a.club_id=cm.club_id and a.student_id=u.id
      where cm.club_id=$1 and cm.role='student' group by u.id,u.username,u.name,cm.is_lead,p.handle,p.rating,p.id order by u.name,u.id`, [m.clubId, timeZone]);
    const ids = students.map(s => s.userId), profiles = students.map(s => s.profileId).filter((x): x is number => x !== null);
    // Codeforces days (last 60): submissions, and problems solved for the first time ever (re-solves never count),
    // the same day rule as the student's own consistency (OV8), so mentor and student see the same practice days.
    const { rows: cfDays } = await pool.query<{ profileId: number; day: string; submissions: number; solved: number }>(
      `with subs as (select s.profile_id,(s.created_at at time zone $2)::date as d,count(*)::int as n from user_cf_submissions s
         where s.profile_id=any($1::int[]) and s.created_at >= now()-interval '61 days' group by 1,2),
       firsts as (select f.profile_id,(f.at_ at time zone $2)::date as d,count(*)::int as n from (select profile_id,problem_key,min(created_at) as at_
         from user_cf_submissions where profile_id=any($1::int[]) and verdict='OK' and problem_key is not null group by 1,2) f
         where f.at_ >= now()-interval '61 days' group by 1,2)
       select coalesce(a.profile_id,b.profile_id) as "profileId",to_char(coalesce(a.d,b.d),'YYYY-MM-DD') as day,
         coalesce(a.n,0) as submissions,coalesce(b.n,0) as solved from subs a full join firsts b on a.profile_id=b.profile_id and a.d=b.d`, [profiles, timeZone]);
    // Ticks on sheets shared with this club whose sharer is still staff here (same rule as club sheets).
    const { rows: sheetDays } = await pool.query<{ userId: number; day: string; ticks: number }>(
      `select c.user_id as "userId",to_char((c.checked_at at time zone $3)::date,'YYYY-MM-DD') as day,count(*)::int as ticks
       from sheet_item_checks c join sheet_items i on i.id=c.item_id join sheets sh on sh.id=i.sheet_id
       join sheet_clubs sc on sc.sheet_id=sh.id join club_memberships staff on staff.club_id=sc.club_id and staff.user_id=sh.owner_id and staff.role in ('owner','mentor')
       where sc.club_id=$1 and c.user_id=any($2::int[]) and c.checked_at >= now()-interval '61 days' group by 1,2`, [m.clubId, ids, timeZone]);
    const { rows: ratingRows } = await pool.query<{ profileId: number; old: number | null; latest: number | null }>(
      `select profile_id as "profileId",
         (array_agg(old_rating order by rating_update_at) filter (where rating_update_at >= now()-interval '30 days'))[1] as old,
         (array_agg(new_rating order by rating_update_at desc))[1] as latest
       from user_cf_rating_changes where profile_id=any($1::int[]) group by 1`, [profiles]);
    const { rows: waiting } = await pool.query<{ userId: number; n: number }>(`select student_id as "userId",count(*)::int as n from coach_requests
      where club_id=$1 and reply is null and student_id=any($2::int[]) group by 1`, [m.clubId, ids]);
    const dayAdd = (day: string, n: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const rows = students.map(s => {
      const active = new Map<string, { submissions: number; solved: number; ticks: number }>();
      const today0 = { submissions: 0, solved: 0, ticks: 0 };
      const at = (day: string) => active.get(day) ?? active.set(day, { submissions: 0, solved: 0, ticks: 0 }).get(day)!;
      // A practice day = a first solve or a tick on a club sheet. Submissions alone (wrong answers, re-solves) don't count.
      for (const d of cfDays.filter(d => d.profileId === s.profileId)) {
        if (d.solved > 0) Object.assign(at(d.day), { submissions: d.submissions, solved: d.solved });
        else if (d.day === today) today0.submissions = d.submissions;
      }
      for (const d of sheetDays.filter(d => d.userId === s.userId)) at(d.day).ticks = d.ticks;
      const t = active.get(today) ?? today0;
      const last7 = Array.from({ length: 7 }, (_, i) => dayAdd(today, i - 6)).map(day => ({ day, active: active.has(day) }));
      const lastActive = [...active.keys()].sort().at(-1) ?? null;
      const idleDays = lastActive ? Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${lastActive}T00:00:00Z`)) / 86_400_000) : null;
      const r = ratingRows.find(x => x.profileId === s.profileId);
      const { profileId: _hidden, ...rest } = s;
      return { ...rest, today: t, last7, activeDays7: last7.filter(d => d.active).length, lastActive, idleDays,
        ratingChange30: r && r.old !== null && r.latest !== null ? r.latest - r.old : null,
        waitingRequests: waiting.find(w => w.userId === s.userId)?.n ?? 0 };
    });
    return { timeZone, today, students: rows, totals: {
      students: rows.length,
      practisedToday: rows.filter(r => r.today.solved + r.today.ticks > 0).length,
      solvedToday: rows.reduce((n, r) => n + r.today.solved, 0),
      idle3: rows.filter(r => r.idleDays === null || r.idleDays >= 3).length,
      overdue: rows.reduce((n, r) => n + r.overdue, 0),
      waitingRequests: rows.reduce((n, r) => n + r.waitingRequests, 0),
    } };
  }

  // ---- assignments and comments (D17, D30, D32) -----------------------------------------
  async function lookupProblem(m: Membership, query: string) {
    if (!allows(m.role, "assign")) throw new HttpError(403, "Your role in this club can't do that");
    const ref = parseProblemRef(query);
    if (!ref) throw new HttpError(400, "Enter a problem like 1850C or paste its Codeforces link");
    const find = async () => (await pool.query(`select key,name,rating,contest_id as "contestId",problem_index as index from cf_problems
      where contest_id=$1 and upper(problem_index)=$2 order by in_problemset desc limit 1`, [ref.contestId, ref.index])).rows[0];
    let problem = await find();
    if (!problem) {
      const current = await fetchLatestProblems();
      problem = await find();
      if (!problem) throw new HttpError(404, missingProblemMessage(`${ref.contestId}${ref.index}`, current));
    }
    return problem;
  }
  async function assign(m: Membership, input: z.output<typeof assignmentInput>) {
    if (!allows(m.role, "assign")) throw new HttpError(403, "Your role in this club can't do that");
    return tx(async client => {
      await lockClub(client, m.clubId);
      await recheck(client, m, "assign");
      const { rows: [problem] } = await client.query("select key from cf_problems where key=$1", [input.problemKey]);
      if (!problem) throw new HttpError(400, "That problem isn't in the catalog");
      const { rows: targets } = input.students === "all"
        ? await client.query<{ user_id: number }>("select user_id from club_memberships where club_id=$1 and role='student'", [m.clubId])
        : await client.query<{ user_id: number }>("select user_id from club_memberships where club_id=$1 and role='student' and user_id=any($2::int[])", [m.clubId, input.students]);
      if (input.students !== "all" && targets.length !== new Set(input.students).size) throw new HttpError(400, "Assign only to current students of this club");
      if (!targets.length) throw new HttpError(400, "This club has no students yet");
      for (const target of targets) await client.query(`insert into club_assignments(club_id,mentor_id,student_id,problem_key,note,due_on)
        values($1,$2,$3,$4,$5,$6)`, [m.clubId, m.userId, target.user_id, input.problemKey, input.note || null, input.dueOn ?? null]);
      return { assigned: targets.length };
    });
  }
  async function assignments(m: Membership, studentId?: number) {
    // Students see their own; mentors and owners see current students' assignments only (D18).
    const scope = m.role === "student" ? "and a.student_id=$2" : studentId ? "and a.student_id=$3" : "";
    const params: unknown[] = [m.clubId, m.userId]; if (m.role !== "student" && studentId) params.push(studentId);
    const { rows } = await pool.query(`select a.id,a.problem_key as "problemKey",cp.name as "problemName",cp.rating as "problemRating",cp.url,
      a.note,a.due_on as "dueOn",a.created_at as "createdAt",${doneSql("a")} as done,(a.done_at is null and ${doneSql("a")}) as "autoDone",
      u.id as "studentId",u.username as "studentUsername",u.name as "studentName",mu.name as "mentorName",
      exists(select 1 from club_assignment_comments c where c.assignment_id=a.id and c.author_id<>$2
        and c.created_at > coalesce((select r.last_seen_at from club_assignment_reads r where r.assignment_id=a.id and r.user_id=$2),'-infinity')) as "hasNew"
      from club_assignments a join club_memberships cm on cm.club_id=a.club_id and cm.user_id=a.student_id and cm.role='student'
      join users u on u.id=a.student_id left join users mu on mu.id=a.mentor_id join cf_problems cp on cp.key=a.problem_key
      where a.club_id=$1 ${scope} order by ${doneSql("a")},a.due_on nulls last,a.id desc limit 500`, params);
    const { rows: [sync] } = await pool.query(`select max(p.last_synced_at) as "lastSyncedAt" from user_cf_profiles p where p.active and p.user_id=$1`, [m.userId]);
    return { assignments: rows, lastSyncedAt: m.role === "student" ? sync?.lastSyncedAt ?? null : null };
  }
  /** An assignment the member may read and comment on: their own as a student, or any current student's as staff. */
  async function visibleAssignment(m: Membership, assignmentId: number) {
    const { rows: [a] } = await pool.query<{ student_id: number }>(`select a.student_id from club_assignments a
      join club_memberships cm on cm.club_id=a.club_id and cm.user_id=a.student_id and cm.role='student'
      where a.id=$1 and a.club_id=$2`, [assignmentId, m.clubId]);
    if (!a || (m.role === "student" && a.student_id !== m.userId)) throw new HttpError(404, "Assignment not found");
    return a;
  }
  async function setDone(m: Membership, assignmentId: number, done: boolean) {
    const a = await visibleAssignment(m, assignmentId);
    if (a.student_id !== m.userId) throw new HttpError(403, "Only the student can mark their assignment done");
    await pool.query(`update club_assignments set done_at=${done ? "coalesce(done_at,now())" : "null"} where id=$1`, [assignmentId]);
    return { id: assignmentId, done };
  }
  async function comments(m: Membership, assignmentId: number) {
    await visibleAssignment(m, assignmentId);
    const { rows } = await pool.query(`select c.id,c.body,c.created_at as "createdAt",u.id as "authorId",u.username as "authorUsername",u.name as "authorName"
      from club_assignment_comments c join users u on u.id=c.author_id where c.assignment_id=$1 order by c.created_at,c.id limit 500`, [assignmentId]);
    await pool.query(`insert into club_assignment_reads(assignment_id,user_id,last_seen_at) values($1,$2,now())
      on conflict (assignment_id,user_id) do update set last_seen_at=now()`, [assignmentId, m.userId]);
    return rows;
  }
  async function addComment(m: Membership, assignmentId: number, body: string) {
    await visibleAssignment(m, assignmentId);
    const { rows: [row] } = await pool.query(`insert into club_assignment_comments(assignment_id,author_id,body) values($1,$2,$3)
      returning id,body,created_at as "createdAt"`, [assignmentId, m.userId, body]);
    return row;
  }

  // ---- what is shared (O2, D21, D31) ---------------------------------------------------
  async function sharing(userId: number) {
    const { rows: clubs } = await pool.query(`select c.id,c.name,m.role from club_memberships m join clubs c on c.id=m.club_id
      where m.user_id=$1 order by c.name,c.id`, [userId]);
    const { rows: staff } = await pool.query(`select s.club_id as "clubId",u.username,u.name,s.role from club_memberships mine
      join club_memberships s on s.club_id=mine.club_id and s.role in ('owner','mentor') and s.user_id<>$1
      join users u on u.id=s.user_id where mine.user_id=$1 and mine.role='student' order by u.name`, [userId]);
    const studentClubs = clubs.filter(c => c.role === "student");
    const mentors = new Set(staff.map(s => s.username));
    return { sharedWithMentors: mentors.size, clubs: clubs.map(c => ({ ...c, staff: staff.filter(s => s.clubId === c.id).map(({ clubId: _c, ...s }) => s) })),
      sharesData: studentClubs.length > 0 };
  }

  return { requireMembership: (clubId: number, userId: number, action?: Parameters<typeof requireMembership>[3]) => requireMembership(pool, clubId, userId, action),
    myClubs, createClub, clubDetail, deleteClub, members, changeRole, removeMember, leave,
    setLead, activity, listInvites, createInvite, revokeInvite, previewJoin, join, students, studentSummary, overview,
    lookupProblem, assign, assignments, setDone, comments, addComment, sharing };
}
