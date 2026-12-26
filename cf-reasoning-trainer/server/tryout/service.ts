// "Try it with your handle" (public). One Codeforces call per new handle, answers kept in memory for a short time, nothing saved.
// Students' own syncs share the Codeforces schedule, so visitors get a small hourly share of it and never form a long queue.
import { CodeforcesError, type CodeforcesClient } from "../codeforces/client";
import { HttpError } from "../http";
import { loadTargetModel } from "../training/target-model-data";
import { reachChance, targetState } from "../training/target-model";
import { TRYOUT_PERIODS, type Tryout } from "../../shared/tryout";

export const TRYOUT_LIMITS = { perHour: 200, waiting: 3, keepMs: 15 * 60_000, kept: 500, targets: 4 } as const;
const HOUR = 3_600_000;

export function createTryoutService(client: Pick<CodeforcesClient, "ratings">, now = Date.now) {
  const kept = new Map<string, { until: number; answer: Tryout | null }>(), pending = new Map<string, Promise<Tryout | null>>();
  let started: number[] = [];

  /** null when Codeforces has no such handle. */
  async function lookUp(handle: string): Promise<Tryout | null> {
    let changes; try { changes = await client.ratings(handle); } catch (error) {
      if (error instanceof CodeforcesError && error.code === "not_found") return null;
      throw new HttpError(503, "Codeforces isn't answering right now. Try again in a minute."); }
    const points = changes.map(c => ({ at: c.ratingUpdateTimeSeconds, rating: c.newRating })).sort((a, b) => a.at - b.at);
    const name = changes.at(-1)?.handle ?? handle;
    if (!points.length) return { status: "unrated", handle: name };
    const state = targetState(points, Math.floor(now() / 1000));
    if (!state) return { status: "inactive", handle: name };
    const first = Math.max(800, (Math.floor(state.rating / 100) + 1) * 100);
    return { status: "ok", handle: name, rating: state.rating, targets: Array.from({ length: TRYOUT_LIMITS.targets }, (_, i) => first + i * 100)
      .map(target => ({ target, chances: TRYOUT_PERIODS.map(days => Math.round(reachChance(loadTargetModel(), state, target, days) * 1000) / 1000) })) };
  }
  async function read(handle: string): Promise<Tryout> {
    const key = handle.toLowerCase(), t = now(), hit = kept.get(key);
    let answer = hit && hit.until > t ? hit.answer : undefined;
    if (answer === undefined) {
      let work = pending.get(key);
      if (!work) {
        started = started.filter(s => s > t - HOUR);
        if (pending.size >= TRYOUT_LIMITS.waiting || started.length >= TRYOUT_LIMITS.perHour) throw new HttpError(429, "Lots of people are trying this right now. Try again in a few minutes.");
        started.push(t);
        work = lookUp(handle).then(result => { if (kept.size >= TRYOUT_LIMITS.kept) kept.delete(kept.keys().next().value!); kept.set(key, { until: now() + TRYOUT_LIMITS.keepMs, answer: result }); return result; })
          .finally(() => pending.delete(key));
        pending.set(key, work);
      }
      answer = await work;
    }
    if (!answer) throw new HttpError(404, "Codeforces has no user with that handle. Check the spelling.");
    return answer;
  }
  return { read };
}
export type TryoutService = ReturnType<typeof createTryoutService>;
