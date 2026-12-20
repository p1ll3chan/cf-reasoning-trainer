// S2 coach requests. A student sends a suggestion or a request to the coaches (mentors and owners) of a
// club they belong to. Coaches are notified in a weekly digest: a request joins the digest when the
// week it was sent in ends (weeks run Monday 00:00 to Monday 00:00 UTC). Coaches reply; the student
// sees the reply in the workspace and the club page. No AI and no paid calls (the AI coach is deferred).
import type { Pool } from "pg";
import { HttpError } from "../http";
import { requireMembership } from "../clubs/access";
import { coachRequestInput, coachReplyInput, type CoachRequestInput } from "../../shared/coach";

/** Start of the UTC week (Monday 00:00) containing `at`. */
export function weekStart(at: Date) {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d;
}

const ROW = `r.id, r.club_id as "clubId", c.name as "clubName", r.kind, r.problem_key as "problemKey", p.name as "problemName", r.body, r.reply,
  r.replied_at as "repliedAt", r.created_at as "createdAt", r.student_seen_at as "studentSeenAt", s.name as "studentName", s.id as "studentId", rb.name as "repliedByName"`;
const FROM = `from coach_requests r join clubs c on c.id=r.club_id join users s on s.id=r.student_id left join users rb on rb.id=r.replied_by
  left join cf_problems p on p.key=r.problem_key`;

export function createCoachService(pool: Pool, { now = () => new Date() }: { now?: () => Date } = {}) {
  async function send(userId: number, raw: unknown) {
    const input: CoachRequestInput = coachRequestInput.parse(raw);
    await requireMembership(pool, input.clubId, userId, "view");
    const { rows: [open] } = await pool.query(`select count(*)::int as n from coach_requests where student_id=$1 and club_id=$2 and reply is null`, [userId, input.clubId]);
    if (open.n >= 10) throw new HttpError(409, "You have 10 open requests in this club. Wait for your coach to answer some first.");
    const { rows: [row] } = await pool.query(`insert into coach_requests(club_id,student_id,kind,problem_key,body) values($1,$2,$3,$4,$5) returning id, created_at as "createdAt"`,
      [input.clubId, userId, input.kind, input.problemKey ?? null, input.body.trim()]);
    return { ...row, digestAt: new Date(weekStart(row.createdAt).getTime() + 7 * 86_400_000) };
  }

  /** The caller's own requests in clubs they still belong to, newest first. */
  async function mine(userId: number) {
    const { rows } = await pool.query(`select ${ROW} ${FROM} join club_memberships m on m.club_id=r.club_id and m.user_id=r.student_id
      where r.student_id=$1 order by r.created_at desc limit 50`, [userId]);
    return rows;
  }
  async function markSeen(userId: number) {
    await pool.query(`update coach_requests set student_seen_at=now() where student_id=$1 and reply is not null and student_seen_at is null`, [userId]);
  }

  /** A club's requests for its coaches. Only from current members (privacy: a student who left takes their requests along). */
  async function inbox(clubId: number, userId: number) {
    await requireMembership(pool, clubId, userId, "seeStudents");
    const boundary = weekStart(now());
    const { rows } = await pool.query(`select ${ROW} ${FROM} join club_memberships m on m.club_id=r.club_id and m.user_id=r.student_id
      where r.club_id=$1 order by (r.reply is null) desc, r.created_at desc limit 200`, [clubId]);
    return { weekStart: boundary, rows: rows.map(r => ({ ...r, inDigest: new Date(r.createdAt) < boundary })) };
  }

  async function reply(clubId: number, requestId: number, userId: number, raw: unknown) {
    await requireMembership(pool, clubId, userId, "seeStudents");
    const { reply: text } = coachReplyInput.parse(raw);
    const { rows: [row] } = await pool.query(`update coach_requests r set reply=$3, replied_by=$4, replied_at=now(), student_seen_at=null
      from club_memberships m where r.id=$1 and r.club_id=$2 and m.club_id=r.club_id and m.user_id=r.student_id returning r.id`, [requestId, clubId, text.trim(), userId]);
    if (!row) throw new HttpError(404, "Request not found");
    return { id: row.id };
  }

  /** Badge counts: the weekly digest for coaches and unread replies for students. */
  async function notifications(userId: number) {
    const boundary = weekStart(now());
    const { rows: [digest] } = await pool.query(`select count(*)::int as n from coach_requests r
      join club_memberships coach on coach.club_id=r.club_id and coach.user_id=$1 and coach.role in ('owner','mentor')
      join club_memberships st on st.club_id=r.club_id and st.user_id=r.student_id
      where r.reply is null and r.created_at < $2`, [userId, boundary]);
    const { rows: [replies] } = await pool.query(`select count(*)::int as n from coach_requests r join club_memberships m on m.club_id=r.club_id and m.user_id=r.student_id
      where r.student_id=$1 and r.reply is not null and r.student_seen_at is null`, [userId]);
    return { coachDigest: digest.n, newReplies: replies.n, weekStart: boundary };
  }

  return { send, mine, markSeen, inbox, reply, notifications };
}
export type CoachService = ReturnType<typeof createCoachService>;
