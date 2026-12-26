// C13 club announcements. Every member reads them; owners, mentors and club leads post, edit and delete.
import type { Pool } from "pg";
import { HttpError } from "../http";
import { allows, type Membership } from "./access";
import { ANNOUNCEMENT_LIMITS, type Announcement, type AnnouncementInput, type ClubAnnouncements, type UnreadAnnouncement } from "../../shared/announcements";

// New to member m: posted by someone else since they joined, still current, and not seen on the club page yet.
const IS_NEW = `(a.id>m.announcement_seen_id and a.created_at>=m.joined_at and a.created_by is distinct from m.user_id and (a.top_until is null or a.top_until>now()))`;

export function createClubAnnouncements(pool: Pool) {
  const mayEdit = (m: Membership) => allows(m.role, "announce", m.lead);
  const requireEditor = (m: Membership) => { if (!mayEdit(m)) throw new HttpError(403, "Only mentors and club leads can post announcements"); };

  async function list(m: Membership): Promise<ClubAnnouncements> {
    const { rows: items } = await pool.query<Announcement>(`select a.id,a.title,a.body,a.top_until as "topUntil",case when cm.user_id is not null then u.name end as "postedBy",
        a.created_at as "createdAt",a.updated_at>a.created_at as edited,${IS_NEW} as "isNew"
      from club_announcements a join club_memberships m on m.club_id=a.club_id and m.user_id=$2
      left join users u on u.id=a.created_by left join club_memberships cm on cm.club_id=a.club_id and cm.user_id=a.created_by
      where a.club_id=$1 order by a.id desc`, [m.clubId, m.userId]);
    return { canEdit: mayEdit(m), items };
  }
  async function create(m: Membership, a: AnnouncementInput) {
    requireEditor(m);
    const { rows: [row] } = await pool.query<{ id: number }>(`insert into club_announcements(club_id,created_by,title,body,top_until)
      select $1,$2,$3,$4,$5 where (select count(*) from club_announcements where club_id=$1) < ${ANNOUNCEMENT_LIMITS.perClub} returning id`, [m.clubId, m.userId, a.title, a.body, a.topUntil]);
    if (!row) throw new HttpError(409, `A club can have ${ANNOUNCEMENT_LIMITS.perClub} announcements. Delete old ones first.`);
    return row;
  }
  async function update(m: Membership, id: number, a: AnnouncementInput) {
    requireEditor(m);
    const { rows: [row] } = await pool.query("update club_announcements set title=$3,body=$4,top_until=$5,updated_at=now() where club_id=$1 and id=$2 returning id", [m.clubId, id, a.title, a.body, a.topUntil]);
    if (!row) throw new HttpError(404, "That announcement was already deleted");
    return row;
  }
  async function remove(m: Membership, id: number) {
    requireEditor(m);
    const { rowCount } = await pool.query("delete from club_announcements where club_id=$1 and id=$2", [m.clubId, id]);
    if (!rowCount) throw new HttpError(404, "That announcement was already deleted");
    return { deleted: true };
  }
  /** Remembers the newest announcement the member was shown. One posted a moment later stays new, and the mark never moves back. */
  async function markSeen(m: Membership, id: number) {
    await pool.query(`update club_memberships m set announcement_seen_id=greatest(m.announcement_seen_id,a.id)
      from club_announcements a where a.id=$3 and a.club_id=$1 and m.club_id=$1 and m.user_id=$2`, [m.clubId, m.userId, id]);
    return { seen: true };
  }
  /** New announcements across the caller's current clubs, newest first. */
  async function unread(userId: number): Promise<UnreadAnnouncement[]> {
    const { rows } = await pool.query<UnreadAnnouncement>(`select a.id,a.club_id as "clubId",c.name as "clubName",a.title from club_memberships m
      join club_announcements a on a.club_id=m.club_id join clubs c on c.id=m.club_id where m.user_id=$1 and ${IS_NEW} order by a.id desc limit ${ANNOUNCEMENT_LIMITS.unread}`, [userId]);
    return rows;
  }
  return { list, create, update, remove, markSeen, unread };
}
export type ClubAnnouncementsService = ReturnType<typeof createClubAnnouncements>;
