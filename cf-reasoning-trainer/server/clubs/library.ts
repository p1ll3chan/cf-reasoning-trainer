// C10 club library. Every member reads it; owners, mentors and club leads add, edit and delete links.
import type { Pool } from "pg";
import { HttpError } from "../http";
import { allows, type Membership } from "./access";
import { LIBRARY_LIMITS, type ClubLibrary, type ClubLink, type ClubLinkInput } from "../../shared/library";

export function createClubLibrary(pool: Pool) {
  const mayEdit = (m: Membership) => allows(m.role, "editLibrary", m.lead);
  const requireEditor = (m: Membership) => { if (!mayEdit(m)) throw new HttpError(403, "Only mentors and club leads can change the library"); };
  const values = (l: ClubLinkInput) => [l.title, l.url, l.topic, l.note];
  const unique = async <T>(work: Promise<T>) => { try { return await work; } catch (error) {
    if ((error as { code?: string }).code === "23505") throw new HttpError(409, "That link is already in the library");
    throw error; } };

  async function list(m: Membership): Promise<ClubLibrary> {
    const { rows: links } = await pool.query<ClubLink>(`select l.id,l.title,l.url,l.topic,l.note,case when cm.user_id is not null then u.name end as "addedBy",l.created_at as "createdAt"
      from club_links l left join users u on u.id=l.created_by left join club_memberships cm on cm.club_id=l.club_id and cm.user_id=l.created_by
      where l.club_id=$1 order by l.created_at desc,l.id desc`, [m.clubId]);
    return { canEdit: mayEdit(m), links };
  }
  async function create(m: Membership, link: ClubLinkInput) {
    requireEditor(m);
    const { rows: [row] } = await unique(pool.query<{ id: number }>(`insert into club_links(club_id,created_by,title,url,topic,note)
      select $1,$2,$3,$4,$5,$6 where (select count(*) from club_links where club_id=$1) < ${LIBRARY_LIMITS.links} returning id`, [m.clubId, m.userId, ...values(link)]));
    if (!row) throw new HttpError(409, `A library can have ${LIBRARY_LIMITS.links} links. Delete old ones first.`);
    return row;
  }
  async function update(m: Membership, id: number, link: ClubLinkInput) {
    requireEditor(m);
    const { rows: [row] } = await unique(pool.query("update club_links set title=$3,url=$4,topic=$5,note=$6,updated_at=now() where club_id=$1 and id=$2 returning id", [m.clubId, id, ...values(link)]));
    if (!row) throw new HttpError(404, "That link was already deleted");
    return row;
  }
  async function remove(m: Membership, id: number) {
    requireEditor(m);
    const { rowCount } = await pool.query("delete from club_links where club_id=$1 and id=$2", [m.clubId, id]);
    if (!rowCount) throw new HttpError(404, "That link was already deleted");
    return { deleted: true };
  }
  return { list, create, update, remove };
}
export type ClubLibraryService = ReturnType<typeof createClubLibrary>;
