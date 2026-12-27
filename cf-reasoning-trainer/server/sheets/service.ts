// C3 problem sheets (docs/CLUB_PLATFORM_PLAN.md D36-D43). A sheet is private to its owner unless the
// owner shares it with a club they are staff of; who may see it is decided on every read (A3, OV5).
// Club roles are checked only through server/clubs/access.ts (D9).
import type { Pool, PoolClient } from "pg";
import type { z } from "zod";
import { HttpError } from "../http";
import { requireMembership } from "../clubs/access";
import { SHEET_LIMITS, consistencyStats, normalizeRows, type PracticeDay, type createSheetInput } from "../../shared/sheets";

type CreateInput = z.output<typeof createSheetInput>;

// The clubs through which the viewer sees sheet s: tagged on it, the viewer is a member, and its owner is still staff there.
// Clubs the viewer isn't in are never named to them.
const SHARED_CLUBS = (viewer: string) => `sheet_clubs sc join clubs c on c.id=sc.club_id
  join club_memberships v on v.club_id=sc.club_id and v.user_id=${viewer}
  join club_memberships o on o.club_id=sc.club_id and o.user_id=s.owner_id and o.role in ('owner','mentor') where sc.sheet_id=s.id`;
const CLUBS = (viewer: string) => `(select coalesce(json_agg(json_build_object('id',c.id,'name',c.name) order by c.name,c.id),'[]') from ${SHARED_CLUBS(viewer)}) as clubs`;
// The viewer may see sheet s: they own it, or one of its clubs shows it to them.
const VISIBLE = (viewer: string) => `(s.owner_id=${viewer} or exists(select 1 from ${SHARED_CLUBS(viewer)}))`;
type SheetClub = { id: number; name: string };
// Codeforces items resolve to the catalog key on read, so a newer contest matches after a catalog sync (OV9).
const KEY = (i: string) => `('c:'||${i}.contest_id||':'||${i}.problem_index)`;
// Done for one user: their own tick-off, or an accepted submission from their active profile (D43, like C1).
const DONE = (i: string, user: string) => `(exists(select 1 from sheet_item_checks c where c.item_id=${i}.id and c.user_id=${user})
  or (${i}.contest_id is not null and exists(select 1 from user_cf_submissions sub join user_cf_profiles p on p.id=sub.profile_id
    where p.user_id=${user} and p.active and sub.verdict='OK' and sub.problem_key=${KEY(i)})))`;

export function createSheetService(pool: Pool, now: () => Date = () => new Date()) {
  async function tx<T>(work: (client: PoolClient) => Promise<T>) {
    const client = await pool.connect();
    try { await client.query("begin"); const result = await work(client); await client.query("commit"); return result; }
    catch (error) { await client.query("rollback").catch(() => undefined); throw error; }
    finally { client.release(); }
  }
  async function visibleSheet(sheetId: number, userId: number) {
    const { rows: [sheet] } = await pool.query(`select s.id,s.title,s.source_name as "sourceName",${CLUBS("$2")},s.owner_id as "ownerId",s.color,s.wallpaper,s.sticker,
      s.created_at as "createdAt",u.name as "ownerName" from sheets s join users u on u.id=s.owner_id
      where s.id=$1 and ${VISIBLE("$2")}`, [sheetId, userId]);
    if (!sheet) throw new HttpError(404, "Sheet not found");
    return sheet as { id: number; title: string; sourceName: string; clubs: SheetClub[]; ownerId: number; createdAt: Date; ownerName: string };
  }
  async function ownSheet(sheetId: number, userId: number) {
    const sheet = await visibleSheet(sheetId, userId);
    if (sheet.ownerId !== userId) throw new HttpError(403, "Only the sheet's owner can change it");
    return sheet;
  }

  async function list(userId: number) {
    const { rows } = await pool.query(`select s.id,s.title,s.color,s.wallpaper,s.sticker,s.source_name as "sourceName",${CLUBS("$1")},s.owner_id=$1 as mine,u.name as "ownerName",s.created_at as "createdAt",
      (select count(*)::int from sheet_items i where i.sheet_id=s.id) as total,
      (select count(*)::int from sheet_items i where i.sheet_id=s.id and ${DONE("i", "$1")}) as done
      from sheets s join users u on u.id=s.owner_id
      where ${VISIBLE("$1")} order by (s.owner_id=$1) desc, s.created_at desc, s.id desc`, [userId]);
    return rows;
  }

  /** Replaces the clubs a sheet is tagged with, after checking the caller may share with each one (D39). */
  async function tagClubs(client: PoolClient, sheetId: number, userId: number, clubIds: number[]) {
    for (const clubId of clubIds) await requireMembership(client, clubId, userId, "shareSheet");
    await client.query("delete from sheet_clubs where sheet_id=$1 and not (club_id = any($2::int[]))", [sheetId, clubIds]);
    await client.query("insert into sheet_clubs(sheet_id,club_id) select $1,unnest($2::int[]) on conflict do nothing", [sheetId, clubIds]);
  }

  async function create(userId: number, input: CreateInput) {
    const { items, skipped } = normalizeRows(input.rows);
    if (!items.length) {
      const detail = skipped.slice(0, 5).map(s => `row ${s.row}: ${s.reason}`).join("; ");
      throw new HttpError(400, `No valid problems in this file${detail ? ` (${detail})` : ""}`);
    }
    return tx(async client => {
      // One account's sheet count is checked under a row lock so two uploads can't both pass the cap.
      await client.query("select id from users where id=$1 for update", [userId]);
      const { rows: [count] } = await client.query<{ n: number }>("select count(*)::int as n from sheets where owner_id=$1", [userId]);
      if (count.n >= SHEET_LIMITS.sheetsPerAccount) throw new HttpError(409, `You can keep at most ${SHEET_LIMITS.sheetsPerAccount} sheets. Delete one first.`);
      const { rows: [sheet] } = await client.query<{ id: number }>("insert into sheets(owner_id,title,source_name) values($1,$2,$3) returning id",
        [userId, input.title, input.sourceName]);
      await client.query(`insert into sheet_items(sheet_id,position,url,title,note,contest_id,problem_index)
        select $1, x.position, x.url, x.title, x.note, x.contest_id, x.problem_index
        from jsonb_to_recordset($2::jsonb) as x(position int, url text, title text, note text, contest_id int, problem_index text)`,
        [sheet.id, JSON.stringify(items.map(i => ({ position: i.position, url: i.url, title: i.title, note: i.note, contest_id: i.contestId, problem_index: i.index })))]);
      await tagClubs(client, sheet.id, userId, input.clubIds);
      return { id: sheet.id, added: items.length, skipped };
    });
  }

  async function detail(sheetId: number, userId: number) {
    const sheet = await visibleSheet(sheetId, userId);
    const { rows: items } = await pool.query(`select i.id,i.position,i.url,i.title,i.note,i.contest_id is not null as codeforces,
      cp.rating,cp.name as "problemName",coalesce(cp.tags,'{}') as tags,
      exists(select 1 from sheet_item_checks c where c.item_id=i.id and c.user_id=$2) as checked,
      ${DONE("i", "$2")} as done
      from sheet_items i left join cf_problems cp on cp.key=${KEY("i")} where i.sheet_id=$1 order by i.position`, [sheetId, userId]);
    return { ...sheet, mine: sheet.ownerId === userId, items };
  }

  async function setCheck(sheetId: number, itemId: number, userId: number, checked: boolean) {
    await visibleSheet(sheetId, userId);
    const { rows: [item] } = await pool.query("select id from sheet_items where id=$1 and sheet_id=$2", [itemId, sheetId]);
    if (!item) throw new HttpError(404, "Item not found");
    // Re-ticking keeps the first tick time; unticking removes the day from consistency (OV14).
    if (checked) await pool.query("insert into sheet_item_checks(item_id,user_id,checked_at) values($1,$2,$3) on conflict do nothing", [itemId, userId, now()]);
    else await pool.query("delete from sheet_item_checks where item_id=$1 and user_id=$2", [itemId, userId]);
    return { checked };
  }

  async function rename(sheetId: number, userId: number, title: string) {
    await ownSheet(sheetId, userId);
    await pool.query("update sheets set title=$2 where id=$1", [sheetId, title]);
    return { id: sheetId, title };
  }

  // U6: the gallery look of a sheet the caller owns.
  async function setStyle(sheetId: number, userId: number, style: { color: string; wallpaper: string; sticker: string }) {
    await ownSheet(sheetId, userId);
    await pool.query("update sheets set color=$2,wallpaper=$3,sticker=$4 where id=$1", [sheetId, style.color, style.wallpaper, style.sticker]);
    return { id: sheetId, ...style };
  }

  async function remove(sheetId: number, userId: number) {
    await ownSheet(sheetId, userId);
    await pool.query("delete from sheets where id=$1", [sheetId]);
    return { deleted: true };
  }

  async function share(sheetId: number, userId: number, clubIds: number[]) {
    await ownSheet(sheetId, userId);
    await tx(client => tagClubs(client, sheetId, userId, clubIds));
    return { id: sheetId, clubIds };
  }

  /** Each current student's progress on one sheet shared with this club; staff only (D39). */
  async function clubProgress(clubId: number, sheetId: number, userId: number) {
    await requireMembership(pool, clubId, userId, "seeStudents");
    const { rows: [sheet] } = await pool.query(`select s.id,s.title from sheets s join sheet_clubs sc on sc.sheet_id=s.id where s.id=$1 and sc.club_id=$2
      and exists(select 1 from club_memberships o where o.club_id=sc.club_id and o.user_id=s.owner_id and o.role in ('owner','mentor'))`, [sheetId, clubId]);
    if (!sheet) throw new HttpError(404, "Sheet not found");
    // One solved set per student, not one lookup per item (OV13).
    const { rows } = await pool.query(`with st as (select u.id,u.username,u.name from club_memberships cm join users u on u.id=cm.user_id
        where cm.club_id=$1 and cm.role='student'),
      it as (select i.id, case when i.contest_id is null then null else ${KEY("i")} end as k from sheet_items i where i.sheet_id=$2),
      solved as (select distinct p.user_id, sub.problem_key from user_cf_submissions sub join user_cf_profiles p on p.id=sub.profile_id and p.active
        where sub.verdict='OK' and p.user_id in (select id from st))
      select st.id as "userId",st.username,st.name,(select count(*)::int from it) as total,
        (select count(*)::int from it where exists(select 1 from sheet_item_checks c where c.item_id=it.id and c.user_id=st.id)
          or exists(select 1 from solved where solved.user_id=st.id and solved.problem_key=it.k)) as done
      from st order by done desc, st.name, st.id`, [clubId, sheetId]);
    return { sheet, students: rows };
  }

  /** Sheets shared with a club, for its members (each member's own done count). */
  async function clubSheets(clubId: number, userId: number) {
    await requireMembership(pool, clubId, userId, "view");
    const { rows } = await pool.query(`select s.id,s.title,u.name as "ownerName",
      (select count(*)::int from sheet_items i where i.sheet_id=s.id) as total,
      (select count(*)::int from sheet_items i where i.sheet_id=s.id and ${DONE("i", "$2")}) as done
      from sheets s join users u on u.id=s.owner_id join sheet_clubs sc on sc.sheet_id=s.id where sc.club_id=$1
      and exists(select 1 from club_memberships o where o.club_id=sc.club_id and o.user_id=s.owner_id and o.role in ('owner','mentor'))
      order by s.created_at desc, s.id desc`, [clubId, userId]);
    return rows;
  }

  /** Practice days and stats for several people in one query. A day is a day in each person's own time zone. */
  async function consistencyOf(userIds: number[], fallbackTimeZone?: string) {
    // First-accepted = the earliest OK on each problem in the whole history, so re-solves never count (OV8).
    const { rows } = await pool.query<{ userId: number; timeZone: string; timeZoneFromGoal: boolean; lastSyncedAt: Date | null; today: string; days: PracticeDay[] }>(
      `with who as (select w.*,($3::timestamptz at time zone w.tz)::date as today from (select u.id,coalesce(g.time_zone,$2) as tz,g.user_id is not null as from_goal,p.id as profile_id,p.last_synced_at
          from unnest($1::int[]) u(id) left join training_goals g on g.user_id=u.id left join user_cf_profiles p on p.user_id=u.id and p.active) w),
        first_ok as (select who.id,who.tz,min(sub.created_at) as at_ from who join user_cf_submissions sub on sub.profile_id=who.profile_id
          where sub.verdict='OK' and sub.problem_key is not null group by who.id,who.tz,sub.problem_key),
        events as (select id,(at_ at time zone tz)::date as d,1 as solved,0 as ticks from first_ok
          union all select who.id,(c.checked_at at time zone who.tz)::date,0,1 from who join sheet_item_checks c on c.user_id=who.id),
        days as (select id,d,sum(solved)::int as solved,sum(ticks)::int as ticks from events group by id,d)
      select who.id as "userId",who.tz as "timeZone",who.from_goal as "timeZoneFromGoal",who.last_synced_at as "lastSyncedAt",to_char(who.today,'YYYY-MM-DD') as today,
        coalesce((select json_agg(json_build_object('day',to_char(d.d,'YYYY-MM-DD'),'solved',d.solved,'ticks',d.ticks)) from days d where d.id=who.id and d.d between who.today-200 and who.today),'[]'::json) as days
      from who`, [userIds, fallbackTimeZone ?? "UTC", now()]);
    return new Map(rows.map(({ userId, days, ...r }) => [userId, { ...r, ...consistencyStats(days, r.today) }] as const));
  }
  /** The caller's own practice days and stats; never served on a club route (D41). */
  async function consistency(userId: number, fallbackTimeZone?: string) { return (await consistencyOf([userId], fallbackTimeZone)).get(userId)!; }

  /** Sheets completed in the last `days`, newest first. The finish is the day the last item was first solved or ticked. */
  async function finished(userId: number, days: number) {
    const { rows } = await pool.query<{ sheetId: number; title: string; at: string }>(`select x.id as "sheetId",x.title,x.at_ as at from (
        select s.id,s.title,(select case when count(*)>0 and bool_and(d.at_ is not null) then max(d.at_) end from sheet_items i cross join lateral (select least(
            (select c.checked_at from sheet_item_checks c where c.item_id=i.id and c.user_id=$1),
            (select min(sub.created_at) from user_cf_submissions sub join user_cf_profiles p on p.id=sub.profile_id where p.user_id=$1 and p.active and sub.verdict='OK' and i.contest_id is not null and sub.problem_key=${KEY("i")})) as at_) d
          where i.sheet_id=s.id) as at_ from sheets s where ${VISIBLE("$1")}) x
      where x.at_>$3::timestamptz-make_interval(days => $2) order by x.at_ desc limit 5`, [userId, days, now()]);
    return rows;
  }

  return { list, finished, create, detail, setCheck, rename, setStyle, remove, share, clubSheets, clubProgress, consistency, consistencyOf };
}
