// C9: upcoming contests from Codeforces, AtCoder, CodeChef and LeetCode, saved for every club's calendar.
// Codeforces has an official API. The others publish their contest lists without one, so each parser checks
// what it gets: an unexpected answer is recorded as a failure and the contests saved earlier stay.
import type { Pool } from "pg";
import { z } from "zod";
import { CONTEST_SOURCES, type ContestSource } from "../../shared/calendar";
import type { CodeforcesClient } from "../codeforces/client";

export type FeedContest = { id: string; name: string; url: string; startsAt: Date; endsAt: Date };
const slug = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/), name = z.string().trim().min(1).transform(v => v.slice(0, 200));
const contest = (id: string, title: string, url: string, start: number, seconds: number): FeedContest => {
  if (!Number.isFinite(start) || !(seconds > 0)) throw new Error("Unexpected contest time");
  return { id, name: title, url, startsAt: new Date(start), endsAt: new Date(start + seconds * 1000) };
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };
/** Plain text from a bit of HTML: tags removed, entities decoded. */
export const decode = (html: string) => html.replace(/<[^>]*>/g, "").replace(/&(?:#(\d{1,6})|#x([\da-f]{1,5})|([a-z]+));/gi, (all, dec, hex, word) =>
  dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITIES[word.toLowerCase()] ?? all);

/** AtCoder's contest page: the "Upcoming Contests" table, with start times in Japan time and an explicit offset. */
export function parseAtcoder(html: string): FeedContest[] {
  const from = html.indexOf('id="contest-table-upcoming"'), end = html.indexOf("</table>", from);
  if (from < 0 || end < 0) throw new Error("AtCoder's upcoming contests table is missing");
  const rows = html.slice(from, end).split(/<tr[\s>]/).slice(2);
  return rows.map(row => {
    const time = row.match(/<time[^>]*>(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)([+-]\d\d)(\d\d)<\/time>/), link = row.match(/<a href="\/contests\/([^"/]+)">([\s\S]*?)<\/a>/);
    const length = row.match(/<td[^>]*>\s*(\d{1,4}):(\d\d)\s*<\/td>/);
    if (!time || !link || !length) throw new Error("AtCoder's contest rows have changed");
    const id = slug.parse(link[1]);
    return contest(id, name.parse(decode(link[2])), `https://atcoder.jp/contests/${id}`, Date.parse(`${time[1]}T${time[2]}${time[3]}:${time[4]}`), (Number(length[1]) * 60 + Number(length[2])) * 60);
  });
}

const isoTime = z.string().datetime({ offset: true });
const codechefRow = z.object({ contest_code: slug, contest_name: name, contest_start_date_iso: isoTime, contest_end_date_iso: isoTime });
const codechefList = z.object({ status: z.literal("success"), present_contests: codechefRow.array(), future_contests: codechefRow.array() });
export function parseCodechef(body: unknown): FeedContest[] {
  const list = codechefList.parse(body);
  return [...list.present_contests, ...list.future_contests].map(c => { const start = Date.parse(c.contest_start_date_iso);
    return contest(c.contest_code, c.contest_name, `https://www.codechef.com/${c.contest_code}`, start, (Date.parse(c.contest_end_date_iso) - start) / 1000); });
}

const leetcodeList = z.object({ data: z.object({ upcomingContests: z.object({ title: name, titleSlug: slug, startTime: z.number(), duration: z.number() }).array() }) });
export function parseLeetcode(body: unknown): FeedContest[] {
  return leetcodeList.parse(body).data.upcomingContests.map(c => contest(c.titleSlug, c.title, `https://leetcode.com/contest/${c.titleSlug}/`, c.startTime * 1000, c.duration));
}

export function createContestFeed(pool: Pool, { codeforces, fetchImpl = fetch }: { codeforces: Pick<CodeforcesClient, "contests">; fetchImpl?: typeof fetch }) {
  async function get(url: string, init: RequestInit = {}) {
    const response = await fetchImpl(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000), headers: { "User-Agent": "contest-calendar/1.0", ...init.headers } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response;
  }
  const load: Record<ContestSource, () => Promise<FeedContest[]>> = {
    codeforces: async () => (await codeforces.contests(true)).filter(c => c.phase === "BEFORE" && c.startTimeSeconds !== undefined && c.durationSeconds > 0)
      .map(c => contest(String(c.id), c.name.slice(0, 200), `https://codeforces.com/contests/${c.id}`, c.startTimeSeconds! * 1000, c.durationSeconds)),
    atcoder: async () => parseAtcoder(await (await get("https://atcoder.jp/contests/?lang=en")).text()),
    codechef: async () => parseCodechef(await (await get("https://www.codechef.com/api/list/contests/all?sort_by=START&sorting_order=asc&offset=0&mode=all")).json()),
    leetcode: async () => parseLeetcode(await (await get("https://leetcode.com/graphql", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "{ upcomingContests { title titleSlug startTime duration } }" }) })).json()),
  };

  async function save(source: ContestSource, contests: FeedContest[]) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      // A contest that disappears before it starts was cancelled. Started ones leave the lists normally and are kept.
      await client.query("delete from contest_events where source=$1 and starts_at>now() and not (external_id = any($2::text[]))", [source, contests.map(c => c.id)]);
      for (const c of contests) await client.query(`insert into contest_events(source,external_id,name,url,starts_at,ends_at) values($1,$2,$3,$4,$5,$6)
        on conflict (source,external_id) do update set name=excluded.name,url=excluded.url,starts_at=excluded.starts_at,ends_at=excluded.ends_at`, [source, c.id, c.name, c.url, c.startsAt, c.endsAt]);
      await client.query("update contest_sources set refreshed_at=now(),failing=false where source=$1", [source]);
      await client.query("commit");
    } catch (error) { await client.query("rollback").catch(() => undefined); throw error; }
    finally { client.release(); }
  }
  /** Reloads the sites that are due: every 6 hours, or 30 minutes after a failure. The update claims each one, so parallel requests don't repeat it. */
  async function refresh() {
    const { rows } = await pool.query<{ source: ContestSource }>(`update contest_sources set attempted_at=now()
      where source = any($1::text[]) and (attempted_at is null or attempted_at < now() - case when failing then interval '30 minutes' else interval '6 hours' end) returning source`, [CONTEST_SOURCES]);
    await Promise.all(rows.map(async ({ source }) => {
      try { await save(source, await load[source]()); }
      catch (error) {
        console.error(JSON.stringify({ event: "contest_feed_failed", source, reason: error instanceof z.ZodError ? "unexpected answer" : (error as Error).message.slice(0, 200) }));
        await pool.query("update contest_sources set failing=true where source=$1", [source]).catch(() => undefined);
      }
    }));
  }
  return { refresh };
}
export type ContestFeed = ReturnType<typeof createContestFeed>;
