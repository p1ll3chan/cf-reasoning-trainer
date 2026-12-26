// Who's online. Last activity lives in memory only: no history is written, and it's gone after a restart.
// It's shown in a club only for members who turned sharing on there (club_memberships.share_online).
import type { Pool } from "pg";
import type { Membership } from "./access";
import type { ClubOnline } from "../../shared/practice";

/** An open page asks for something at least every five minutes, so this is just over that. */
export const ONLINE_MS = 6 * 60_000;
export function createPresence(pool: Pool, now = Date.now) {
  const seen = new Map<number, number>();
  function touch(userId: number) {
    seen.set(userId, now());
    if (seen.size > 5000) for (const [id, at] of seen) if (at < now() - ONLINE_MS) seen.delete(id);
  }
  const leave = (userId: number) => { seen.delete(userId); };
  async function list(m: Membership): Promise<ClubOnline> {
    const { rows } = await pool.query<{ userId: number; name: string; role: string }>(`select cm.user_id as "userId",u.name,cm.role from club_memberships cm join users u on u.id=cm.user_id
      where cm.club_id=$1 and cm.share_online order by u.name,u.id`, [m.clubId]);
    const since = now() - ONLINE_MS;
    return { sharing: rows.some(r => r.userId === m.userId), online: rows.filter(r => r.userId !== m.userId && (seen.get(r.userId) ?? 0) > since) };
  }
  async function share(m: Membership, on: boolean) {
    await pool.query("update club_memberships set share_online=$3 where club_id=$1 and user_id=$2", [m.clubId, m.userId, on]);
    return { on };
  }
  return { touch, leave, list, share };
}
export type Presence = ReturnType<typeof createPresence>;
