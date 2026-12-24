// C9 club calendar. Every member reads it; owners, mentors and club leads edit the club's own meetings and events.
import type { Pool } from "pg";
import { HttpError } from "../http";
import { allows, type Membership } from "./access";
import { CALENDAR_LIMITS, type ClubCalendar, type ClubEventInput } from "../../shared/calendar";
import type { ContestFeed } from "./contest-feed";

export function createClubCalendar(pool: Pool, feed: ContestFeed) {
  const mayEdit = (m: Membership) => allows(m.role, "editCalendar", m.lead);
  const requireEditor = (m: Membership) => { if (!mayEdit(m)) throw new HttpError(403, "Only mentors and club leads can change the calendar"); };

  async function list(m: Membership, from: string, to: string): Promise<ClubCalendar> {
    // Saved contests are shown at once while newer ones load. Only the very first visit waits, and not for long.
    // Read this before refreshing, or a quick site would make the list look loaded while the others are still on their way.
    const { rows: [state] } = await pool.query<{ empty: boolean }>("select bool_and(refreshed_at is null) as empty from contest_sources");
    const refreshing = feed.refresh().catch(() => undefined);
    if (state.empty) {
      let timer: NodeJS.Timeout | undefined;
      await Promise.race([refreshing, new Promise(resolve => { timer = setTimeout(resolve, 8000); })]);
      clearTimeout(timer);
    }
    const { rows: items } = await pool.query(`select id,kind,"eventId",title,"startsAt","endsAt",url,location,details from (
        select source||':'||external_id as id,source as kind,null::int as "eventId",name as title,starts_at as "startsAt",ends_at as "endsAt",url,null as location,null as details from contest_events
        union all select 'club-contest:'||id,'club-contest',null,title,starts_at,starts_at+duration_minutes*interval '1 minute',null,null,null from club_contests where club_id=$1
        union all select 'event:'||id,kind,id,title,starts_at,ends_at,link,location,details from club_events where club_id=$1) x
      where "startsAt" < $3 and "endsAt" > $2 order by "startsAt",title,id`, [m.clubId, from, to]);
    const { rows: sources } = await pool.query(`select source,refreshed_at as "refreshedAt",failing from contest_sources order by source`);
    return { canEdit: mayEdit(m), items, sources };
  }
  const values = (e: ClubEventInput) => [e.kind, e.title, e.startsAt, e.endsAt, e.location, e.link, e.details];
  async function create(m: Membership, event: ClubEventInput) {
    requireEditor(m);
    const { rows: [row] } = await pool.query<{ id: number }>(`insert into club_events(club_id,created_by,kind,title,starts_at,ends_at,location,link,details)
      select $1,$2,$3,$4,$5,$6,$7,$8,$9 where (select count(*) from club_events where club_id=$1) < ${CALENDAR_LIMITS.clubEvents} returning id`, [m.clubId, m.userId, ...values(event)]);
    if (!row) throw new HttpError(409, `A club can have ${CALENDAR_LIMITS.clubEvents} events. Delete old ones first.`);
    return row;
  }
  async function update(m: Membership, id: number, event: ClubEventInput) {
    requireEditor(m);
    const { rows: [row] } = await pool.query("update club_events set kind=$3,title=$4,starts_at=$5,ends_at=$6,location=$7,link=$8,details=$9,updated_at=now() where club_id=$1 and id=$2 returning id", [m.clubId, id, ...values(event)]);
    if (!row) throw new HttpError(404, "That event was already deleted");
    return row;
  }
  async function remove(m: Membership, id: number) {
    requireEditor(m);
    const { rowCount } = await pool.query("delete from club_events where club_id=$1 and id=$2", [m.clubId, id]);
    if (!rowCount) throw new HttpError(404, "That event was already deleted");
    return { deleted: true };
  }
  return { list, create, update, remove };
}
export type ClubCalendarService = ReturnType<typeof createClubCalendar>;
