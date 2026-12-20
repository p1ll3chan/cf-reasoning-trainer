// Phase 5A-0 rolling lookahead: which dataset problems to analyze next for one
// user, so verified analyses exist before the planner reaches them. It only
// selects keys. Spending is the existing backfill flow: the keys become a
// frozen plan, and every live run needs its own approval (validateApproval).
import { and, eq } from "drizzle-orm";
import type { Pool } from "pg";
import type { Database } from "../db";
import { cfProfiles, cfSubmissions, trainingAssignments, trainingGoals } from "../db/schema";
import { knowledgeCtes } from "../reasoning/knowledge-sql";
import { bandPerformance, localDay, recentlyAssignedKeys, trainingSolved } from "./planner";
import { REASONING_RATING_RANGE } from "../../shared/ratings";

export const LOOKAHEAD_SIZE = 50;
// The reasoning pipeline is frozen at REASONING_RATING_RANGE (D8, C2 D33). A training band whose
// window misses that range gets an explicit out_of_reasoning_range result, never keys outside it.
export type Lookahead = { status: "ok" | "out_of_reasoning_range"; userId: number; day: string; band: number; window: [number, number]; keys: string[]; eligible: number;
  excluded: { solved: number; recentlyAssigned: number; alreadyVerified: number } };

export async function selectLookahead(db: Database, pool: Pool, userId: number, day?: string, limit = LOOKAHEAD_SIZE): Promise<Lookahead> {
  const [goal] = await db.select().from(trainingGoals).where(eq(trainingGoals.userId, userId));
  if (!goal) throw new Error("Set a training goal first");
  const [profile] = await db.select().from(cfProfiles).where(and(eq(cfProfiles.userId, userId), eq(cfProfiles.active, true)));
  const today = day ?? localDay(new Date(), goal.timeZone);
  const history = await db.select().from(trainingAssignments).where(eq(trainingAssignments.userId, userId));
  // The band exactly as the planner derives it.
  const band = bandPerformance(history, profile?.rating ?? null, goal.targetRating).currentBand;
  const window: [number, number] = [Math.max(REASONING_RATING_RANGE[0], band - 100), Math.min(REASONING_RATING_RANGE[1], band + 199)];
  const excluded = { solved: 0, recentlyAssigned: 0, alreadyVerified: 0 };
  if (window[0] > window[1]) return { status: "out_of_reasoning_range", userId, day: today, band, window, keys: [], eligible: 0, excluded };
  const submissions = profile ? await db.select({ key: cfSubmissions.problemKey, verdict: cfSubmissions.verdict }).from(cfSubmissions).where(eq(cfSubmissions.profileId, profile.id)) : [];
  const solved = new Set([...submissions.filter(s => s.verdict === "OK" && s.key).map(s => s.key!), ...trainingSolved(history)]);
  const recent = recentlyAssignedKeys(history, today);
  // Eligible: analyzable statement, a current complete official test set, and no
  // checker requirement (CEO-17: any checker, interaction or file input excludes it).
  const { rows } = await pool.query(`with ${knowledgeCtes()}
    select p.key,p.rating,exists(select 1 from current_versions v where v.problem_key=p.key and v.test_verified) as verified
    from cf_problems p join permitted s on s.problem_key=p.key join dataset_problems dp on dp.problem_key=p.key
    where p.in_problemset and p.rating between $1 and $2 and not dp.checker_required and dp.official_tests_complete
      and exists(select 1 from problem_test_sets ts where ts.problem_key=p.key and ts.is_current and ts.complete)
    order by abs(p.rating-($3::int+30)),p.key`, [window[0], window[1], band]);
  const keys: string[] = [];
  for (const row of rows) {
    if (solved.has(row.key)) { excluded.solved++; continue; }
    if (recent.has(row.key)) { excluded.recentlyAssigned++; continue; }
    if (row.verified) { excluded.alreadyVerified++; continue; }
    if (keys.length < limit) keys.push(row.key);
  }
  return { status: "ok", userId, day: today, band, window, keys, eligible: rows.length, excluded };
}
