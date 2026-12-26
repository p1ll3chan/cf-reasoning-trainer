import { and, asc, desc, eq, gte, inArray, isNotNull, lte, lt, sql } from "drizzle-orm";
import type { Pool } from "pg";
import type { GoalInput, GoalOdds, TrainingEvent } from "../../shared/training";
import { TRACK_FROM, tenths, trackStatus, type GoalTrack } from "../../shared/progress";
import { createHash } from "node:crypto";
import { daysBetween, bandPerformance, capacityForDay, localDay, recommendDay, type Candidate, type PastAssignment } from "./planner";
import { EVIDENCE_FOR_REASON, fitStudent, ratingAt, stretchRanker, toAttempts, topicLevel, type Priors, type SkillAttempt } from "./skill-model";
import { loadSkillPriors } from "./skill-priors";
import { SHOWN_DAYS, MAX_GAP, reachChance, targetState } from "./target-model";
import { loadTargetModel } from "./target-model-data";
import { applyTimerEvent, projectTimer } from "./timer";
import type { Database } from "../db";
import { cfContests, cfProblems, cfProfiles, cfRatingChanges, cfSubmissions, trainingAssignments, trainingDayOverrides, trainingDays, trainingGoals } from "../db/schema";
import { HttpError } from "../http";
import { knowledgeCtes } from "../reasoning/knowledge-sql";
import { TRAINING_RATING_RANGE } from "../../shared/ratings";

type Assignment = typeof trainingAssignments.$inferSelect;
function goalDto(row: typeof trainingGoals.$inferSelect): GoalInput {
  return { targetRating: row.targetRating, deadline: row.deadline, dailyMinutes: row.dailyMinutes, trainingDays: row.trainingDays,
    intensity: row.intensity as GoalInput["intensity"], focus: row.focus as GoalInput["focus"],
    progression: row.progression as GoalInput["progression"], timeZone: row.timeZone };
}
const shiftDay = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10);
function past(row: Assignment): PastAssignment { return row; }
export type Recommender = "rules" | "skill" | "split";
/** Tags too broad to be a useful "focus on" suggestion (U1 outside voice F11). */
export const NOISY_TAGS = new Set(["*special", "implementation", "brute force"]);
/** The strategy that plans new problems for this user (R10): split is a stable 50/50 by user id. */
export function strategyFor(userId: number, recommender: Recommender): "rules" | "skill" {
  if (recommender !== "split") return recommender;
  return createHash("sha256").update(`recommender:${userId}`).digest()[0] % 2 ? "skill" : "rules";
}
/** A student's skill attempts (R13, R14): their Codeforces attempts, with finished training outcomes
 * replacing the Codeforces attempt for the same problem. Ratings come from the student's rating history. */
export function skillAttempts(input: {
  submissions: { problemKey: string | null; verdict: string | null; createdAt: Date; problemRating: number | null }[];
  training: (Pick<PastAssignment, "problemKey" | "rating" | "outcome" | "independent" | "hintUsed" | "editorialUsed"> & { finishedAt: Date | null })[];
  changes: { at: number; rating: number }[]; tags: Map<string, readonly string[]>;
}): SkillAttempt[] {
  const seconds = (date: Date) => Math.floor(date.getTime() / 1000);
  const fromTraining = new Map<string, SkillAttempt>();
  for (const row of input.training) {
    if (!row.finishedAt || (row.outcome !== "solved" && row.outcome !== "unsolved")) continue;
    const at = seconds(row.finishedAt);
    fromTraining.set(row.problemKey, { at, rating: ratingAt(input.changes, at), problemRating: row.rating, tags: input.tags.get(row.problemKey) ?? [],
      solved: row.outcome === "solved" && row.independent === true && !row.hintUsed && !row.editorialUsed });
  }
  const fromCf = toAttempts(input.submissions.filter(s => s.problemKey).map(s => {
    const at = seconds(s.createdAt);
    return { problemKey: s.problemKey!, verdict: s.verdict ?? "", at, rating: ratingAt(input.changes, at), problemRating: s.problemRating };
  })).filter(a => a.problemRating && !fromTraining.has(a.problemKey))
    .map(a => ({ at: a.at, solved: a.solved, rating: a.rating!, problemRating: a.problemRating!, tags: input.tags.get(a.problemKey) ?? [] }));
  return [...fromCf, ...fromTraining.values()].sort((a, b) => a.at - b.at);
}

export function createTrainingService(db: Database, pool: Pool, now: () => Date = () => new Date(),
  options: { recommender: Recommender; priors: Priors | null } = { recommender: "rules", priors: null }) {
  if (options.recommender !== "rules" && !options.priors) throw new Error("A skill recommender needs priors");
  // The read-only skill view uses the model whatever recommender plans the days (U1 D48).
  let readPriors = options.priors;
  const priorsForRead = () => (readPriors ??= loadSkillPriors());

  type SubmissionRow = { key: string | null; verdict: string | null; createdAt: Date; problemRating: number | null };
  /** One student's fitted skill from their CF submissions and finished training (R13, R14). */
  async function studentSkill(profile: { id: number; rating: number | null }, submissions: SubmissionRow[], all: Assignment[], priors: Priors) {
    const changes = (await db.select({ at: cfRatingChanges.updatedAt, rating: cfRatingChanges.newRating }).from(cfRatingChanges)
      .where(eq(cfRatingChanges.profileId, profile.id))).map(c => ({ at: Math.floor(c.at.getTime() / 1000), rating: c.rating }));
    const keys = [...new Set([...submissions.map(s => s.key).filter((k): k is string => !!k), ...all.map(a => a.problemKey)])];
    const tagRows = keys.length ? await db.select({ key: cfProblems.key, tags: cfProblems.tags }).from(cfProblems).where(inArray(cfProblems.key, keys)) : [];
    const attempts = skillAttempts({ submissions: submissions.map(s => ({ problemKey: s.key, verdict: s.verdict, createdAt: s.createdAt, problemRating: s.problemRating })),
      training: all, changes, tags: new Map(tagRows.map(r => [r.key, r.tags])) });
    const rating = profile.rating ?? ratingAt(changes, Math.floor(now().getTime() / 1000));
    return { state: fitStudent(attempts, priors), rating, attempts: attempts.length, rated: profile.rating !== null || changes.length > 0 };
  }

  /** The caller's own skill by topic, weakest first, for the dashboard's focus block (U1 D48). Never on a club route. */
  async function skillProfile(userId: number) {
    const profile = await profileFor(userId);
    if (!profile) return null;
    const submissions = await db.select({ key: cfSubmissions.problemKey, verdict: cfSubmissions.verdict, createdAt: cfSubmissions.createdAt, problemRating: cfSubmissions.problemRating })
      .from(cfSubmissions).where(eq(cfSubmissions.profileId, profile.id));
    const all = await db.select().from(trainingAssignments).where(eq(trainingAssignments.userId, userId));
    const priors = priorsForRead();
    const { state, rating, attempts, rated } = await studentSkill(profile, submissions, all, priors);
    // Levels stay near the rating: the model's larger personal offsets predicted contests worse than the rating alone.
    const tags = [...state.tags.entries()].filter(([tag]) => !NOISY_TAGS.has(tag)).map(([tag, own]) => ({
      tag, level: topicLevel(state, priors, rating, [tag]), attempts: own.n, evidence: own.n >= EVIDENCE_FOR_REASON ? "own" as const : "estimated" as const,
    })).sort((a, b) => a.level - b.level || b.attempts - a.attempts || a.tag.localeCompare(b.tag)).map(({ level, ...t }) => ({ ...t, skill: Math.round(level) }));
    return { rating, rated, attempts, weakest: tags.slice(0, 3), tags };
  }
  // Keys with a machine-verified analysis. Only the fact is used: no analysis field leaves the server here.
  async function verifiedKeys(keys?: string[]) {
    const { rows } = await pool.query(`with ${knowledgeCtes()} select distinct problem_key from current_versions where test_verified
      ${keys ? "and problem_key=any($1::text[])" : ""}`, keys ? [keys] : []);
    return new Set<string>(rows.map(r => r.problem_key));
  }
  async function goalFor(userId: number) {
    const [row] = await db.select().from(trainingGoals).where(eq(trainingGoals.userId, userId));
    return row ?? null;
  }
  async function profileFor(userId: number) {
    const [row] = await db.select({ id: cfProfiles.id, handle: cfProfiles.handle, rating: cfProfiles.rating })
      .from(cfProfiles).where(and(eq(cfProfiles.userId, userId), eq(cfProfiles.active, true)));
    return row ?? null;
  }
  /** T1: the share of similar Codeforces users who reached `target` by `deadline`. The caller's own only, never on a club route. */
  async function goalOdds(userId: number, target: number, deadline: string): Promise<GoalOdds> {
    return oddsAt(await ratingPoints(userId), Math.floor(now().getTime() / 1000), target, deadline);
  }
  async function ratingPoints(userId: number) {
    const profile = await profileFor(userId);
    return profile ? (await db.select({ at: cfRatingChanges.updatedAt, rating: cfRatingChanges.newRating }).from(cfRatingChanges)
      .where(eq(cfRatingChanges.profileId, profile.id)).orderBy(asc(cfRatingChanges.updatedAt))).map(p => ({ at: Math.floor(p.at.getTime() / 1000), rating: p.rating })) : [];
  }
  /** The estimate as it stood at `seconds`, from the contests up to then. */
  function oddsAt(all: { at: number; rating: number }[], seconds: number, target: number, deadline: string): GoalOdds {
    const points = all.filter(p => p.at <= seconds);
    if (!points.length) return { status: "unrated" };
    const days = Math.round(Date.parse(`${deadline}T00:00:00Z`) / 86_400_000 - seconds / 86_400);
    if (points[points.length - 1].rating >= target) return { status: "reached" };
    if (days < 1) return { status: "past" };
    const state = targetState(points, seconds);
    if (!state) return { status: "inactive" };
    if (target - state.rating > MAX_GAP) return { status: "too_far" };
    return { status: "ok", rating: state.rating, target, chance: Math.round(reachChance(loadTargetModel(), state, target, Math.min(days, SHOWN_DAYS)) * 1000) / 1000, days: Math.min(days, SHOWN_DAYS), capped: days > SHOWN_DAYS };
  }
  /** Progress: whether the caller is on track for their own target, since when, and what they have done about it. Never on a club route. */
  async function goalTrack(userId: number): Promise<GoalTrack | null> {
    const goal = await goalFor(userId);
    if (!goal) return null;
    const DAY = 86_400, seconds = Math.floor(now().getTime() / 1000), setAt = Math.floor(goal.targetSetAt.getTime() / 1000);
    const { targetRating: target, deadline } = goal, points = await ratingPoints(userId);
    const odds = oddsAt(points, seconds, target, deadline), status = trackStatus(odds);
    const first = seconds - setAt >= 7 * DAY ? oddsAt(points, setAt, target, deadline) : null;
    const good = (o: GoalOdds) => o.status === "ok" && tenths(o.chance) >= TRACK_FROM.onTrack ? o : null;
    let closer: GoalTrack["closer"] = null, later: GoalTrack["later"] = null;
    if (status === "unlikely" || status === "too_far") {
      const rating = points[points.length - 1].rating;
      for (let t = Math.ceil(target / 50) * 50 - 50; t > rating && t >= TRAINING_RATING_RANGE[0] && !closer; t -= 50) { const o = good(oddsAt(points, seconds, t, deadline)); if (o) closer = { target: t, chance: o.chance }; }
      // Only dates inside the period the estimate was tested on.
      for (let d = 30; d <= SHOWN_DAYS && !later; d += 30) { const day = new Date((seconds + d * DAY) * 1000).toISOString().slice(0, 10);
        if (day <= deadline) continue; const o = good(oddsAt(points, seconds, target, day)); if (o) later = { deadline: day, chance: o.chance }; }
    }
    // Practice days against the plan, in the student's own time zone. Today only counts once it has practice.
    const today = localDay(now(), goal.timeZone), monthAgo = shiftDay(today, -29), setDay = localDay(goal.targetSetAt, goal.timeZone);
    const since = setDay > monthAgo ? setDay : monthAgo;
    const practised = new Set((await pool.query<{ day: string }>(`select distinct (at_ at time zone $2)::date::text as day from (
        select min(s.created_at) as at_ from user_cf_submissions s join user_cf_profiles p on p.id=s.profile_id and p.active where p.user_id=$1 and s.verdict='OK' group by s.problem_key
        union all select checked_at from sheet_item_checks where user_id=$1
        union all select finished_at from training_assignments where user_id=$1 and finished_at is not null and thinking_ms+implementation_ms>0) t
      where at_ > now() - interval '32 days'`, [userId, goal.timeZone])).rows.map(r => r.day));
    const overrides = new Map((await db.select().from(trainingDayOverrides).where(eq(trainingDayOverrides.userId, userId))).map(o => [o.day, o]));
    const plan = goalDto(goal), days = { planned: 0, kept: 0, extra: 0, since };
    for (let day = since; day <= today; day = shiftDay(day, 1)) {
      const did = practised.has(day);
      if (capacityForDay(plan, day, overrides.get(day)) >= 15) { if (did || day < today) days.planned++; if (did) days.kept++; }
      else if (did) days.extra++;
    }
    return { target, deadline, odds, start: first?.status === "ok" ? { chance: first.chance, rating: first.rating, at: goal.targetSetAt.toISOString() } : null,
      days, contests30: points.filter(p => p.at > seconds - 30 * DAY).length, closer, later };
  }
  async function setGoal(userId: number, input: GoalInput) {
    const today = localDay(now(), input.timeZone);
    if (input.deadline < today) throw new HttpError(400, "Deadline must be today or later in your time zone");
    if (daysBetween(today, input.deadline) > 1095) throw new HttpError(400, "Choose a deadline within three years");
    await db.insert(trainingGoals).values({ userId, ...input, trainingDays: [...input.trainingDays].sort((a, b) => a - b), updatedAt: now(), targetSetAt: now() })
      .onConflictDoUpdate({ target: trainingGoals.userId, set: { targetRating: input.targetRating, deadline: input.deadline,
        dailyMinutes: input.dailyMinutes, trainingDays: [...input.trainingDays].sort((a, b) => a - b),
        intensity: input.intensity, focus: input.focus, progression: input.progression, timeZone: input.timeZone, updatedAt: now(),
        targetSetAt: sql`case when ${trainingGoals.targetRating}=${input.targetRating} and ${trainingGoals.deadline}=${input.deadline}::date then ${trainingGoals.targetSetAt} else ${now().toISOString()}::timestamptz end` } });
    const [existingDay] = await db.select({ day: trainingDays.day }).from(trainingDays)
      .where(and(eq(trainingDays.userId, userId), eq(trainingDays.day, today)));
    if (existingDay && await profileFor(userId)) await planToday(userId);
    return overview(userId);
  }
  async function setDayOverride(userId: number, input: { day: string; minutes: number; kind: "break" | "recovery" | "custom" }) {
    const goal = await goalFor(userId);
    if (!goal) throw new HttpError(409, "Set a training goal first");
    const today = localDay(now(), goal.timeZone);
    if (input.day < today || input.day > goal.deadline || daysBetween(today, input.day) > 30) throw new HttpError(400, "Choose a date within the next 30 days and before the deadline");
    await db.insert(trainingDayOverrides).values({ userId, ...input }).onConflictDoUpdate({ target: [trainingDayOverrides.userId, trainingDayOverrides.day],
      set: { minutes: input.minutes, kind: input.kind } });
    if (input.day === today && await profileFor(userId)) await planToday(userId);
    return overview(userId);
  }
  async function listAssignments(userId: number, day: string) {
    const rows = await db.select({ assignment: trainingAssignments, name: cfProblems.name, url: cfProblems.url })
      .from(trainingAssignments).innerJoin(cfProblems, eq(trainingAssignments.problemKey, cfProblems.key))
      .where(and(eq(trainingAssignments.userId, userId), eq(trainingAssignments.day, day)))
      .orderBy(asc(trainingAssignments.priority), asc(trainingAssignments.id));
    const at = now();
    const verified = rows.length ? await verifiedKeys(rows.map(r => r.assignment.problemKey)) : new Set<string>();
    return rows.map(({ assignment, name, url }) => ({ ...assignment, name, url, hasVerifiedAnalysis: verified.has(assignment.problemKey),
      debriefAvailable: assignment.status === "completed" && verified.has(assignment.problemKey), ...projectTimer(assignment, at) }));
  }
  async function overview(userId: number) {
    const [goalRow, profile] = await Promise.all([goalFor(userId), profileFor(userId)]);
    if (!goalRow) return { serverNow: now().toISOString(), goal: null, profile: profile ? { handle: profile.handle, currentRating: profile.rating } : null,
      today: null, progress: null };
    const goal = goalDto(goalRow);
    const today = localDay(now(), goal.timeZone);
    const [override] = await db.select().from(trainingDayOverrides).where(and(eq(trainingDayOverrides.userId, userId), eq(trainingDayOverrides.day, today)));
    const [dayRow] = await db.select().from(trainingDays).where(and(eq(trainingDays.userId, userId), eq(trainingDays.day, today)));
    const all = await db.select().from(trainingAssignments).where(eq(trainingAssignments.userId, userId));
    const performance = bandPerformance(all.map(past), profile?.rating ?? null, goal.targetRating);
    const assignments = await listAssignments(userId, today);
    const capacityMinutes = capacityForDay(goal, today, override);
    const reservedMinutes = assignments.filter(item => !["postponed", "rescheduled"].includes(item.status)).reduce((sum, item) => sum + item.plannedMinutes, 0);
    const recordedTodayMinutes = Math.ceil(assignments.reduce((sum, item) => sum + item.thinkingMs + item.implementationMs, 0) / 60_000);
    const from = localDay(goalRow.updatedAt, goal.timeZone);
    const until = today < goal.deadline ? today : goal.deadline;
    const overrides = await db.select().from(trainingDayOverrides).where(eq(trainingDayOverrides.userId, userId));
    const overrideMap = new Map(overrides.map(item => [item.day, item]));
    let scheduledDays = 0, plannedMinutes = 0, availableMinutes = 0;
    for (let offset = 0; offset <= Math.max(-1, daysBetween(from, until)); offset++) {
      const day = new Date(Date.parse(`${from}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
      const minutes = capacityForDay(goal, day, overrideMap.get(day));
      if (minutes >= 15) {
        scheduledDays++; availableMinutes += minutes;
        const fraction = { light: 0.65, standard: 0.82, intense: 1 }[goal.intensity];
        plannedMinutes += Math.min(minutes, Math.max(15, Math.floor(minutes * fraction)));
      }
    }
    const period = all.filter(item => item.day >= from);
    const recordedMinutes = Math.ceil(period.reduce((sum, item) => sum + item.thinkingMs + item.implementationMs, 0) / 60_000);
    const plannedWorkMinutes = period.filter(item => item.status !== "postponed").reduce((sum, item) => sum + item.plannedMinutes, 0);
    const completedWorkMinutes = period.filter(item => item.status === "completed").reduce((sum, item) => sum + item.plannedMinutes, 0);
    const completedAssignments = period.filter(item => item.status === "completed").length;
    const daysRemaining = Math.max(0, daysBetween(today, goal.deadline));
    const pace = plannedMinutes ? Math.min(1, recordedMinutes / plannedMinutes) : null;
    const assessment = profile?.rating !== null && profile?.rating !== undefined && profile.rating >= goal.targetRating ? "on_track"
      : today > goal.deadline ? "behind" : scheduledDays < 3 || pace === null ? "uncertain" : pace < 0.4 ? "behind" : pace >= 0.75 ? "on_track" : "uncertain";
    return { serverNow: now().toISOString(), goal, profile: profile ? { handle: profile.handle, currentRating: profile.rating } : null,
      recommender: strategyFor(userId, options.recommender),
      today: { day: today, capacityMinutes, generated: !!dayRow, band: dayRow?.band ?? performance.currentBand,
        assignments, reservedMinutes, recordedTodayMinutes, overCapacity: reservedMinutes > capacityMinutes || recordedTodayMinutes > capacityMinutes,
        override: override ? { kind: override.kind, minutes: override.minutes } : null },
      // In skill mode the planned day's band is the skill band, so every screen shows the same band (R16).
      progress: { estimatedReadiness: performance.estimatedReadiness,
        currentTrainingBand: strategyFor(userId, options.recommender) === "skill" && dayRow ? dayRow.band : performance.currentBand,
        bandStats: performance.stats, daysRemaining, scheduledDays, plannedMinutes, availableMinutes, recordedMinutes,
        plannedWorkMinutes, completedWorkMinutes, completedAssignments,
        pace, assessment, assessmentBasis: "Training adherence only; this is not a Codeforces rating forecast." } };
  }
  async function planToday(userId: number) {
    const lock = await pool.connect();
    const key = `training:${userId}`;
    try {
      await lock.query("select pg_advisory_lock(hashtextextended($1, 0))", [key]);
      const goalRow = await goalFor(userId);
      if (!goalRow) throw new HttpError(409, "Set a training goal first");
      const profile = await profileFor(userId);
      if (!profile) throw new HttpError(409, "Connect a Codeforces handle first");
      const goal = goalDto(goalRow);
      const today = localDay(now(), goal.timeZone);
      const [override] = await db.select().from(trainingDayOverrides).where(and(eq(trainingDayOverrides.userId, userId), eq(trainingDayOverrides.day, today)));
      const [existingDay] = await db.select().from(trainingDays).where(and(eq(trainingDays.userId, userId), eq(trainingDays.day, today)));
      // An old running timer cannot be assumed active across a calendar change.
      await db.update(trainingAssignments).set({ status: "unfinished", outcome: "unfinished", segmentStartedAt: null, finishedAt: now() })
        .where(and(eq(trainingAssignments.userId, userId), sql`${trainingAssignments.day} < ${today}`,
          inArray(trainingAssignments.status, ["thinking", "implementing", "paused_thinking", "paused_implementing"])));
      const all = await db.select().from(trainingAssignments).where(eq(trainingAssignments.userId, userId));
      const candidateRows = await db.select({ key: cfProblems.key, rating: cfProblems.rating, name: cfProblems.name,
        url: cfProblems.url, solvedCount: cfProblems.solvedCount, contestStartAt: cfContests.startAt, tags: cfProblems.tags })
        .from(cfProblems).leftJoin(cfContests, eq(cfProblems.contestId, cfContests.id))
        .where(and(eq(cfProblems.inProblemset, true), gte(cfProblems.rating, TRAINING_RATING_RANGE[0]), lte(cfProblems.rating, TRAINING_RATING_RANGE[1]), isNotNull(cfProblems.url)));
      const verified = await verifiedKeys();
      const candidates: Candidate[] = candidateRows.map(item => ({ ...item, rating: item.rating!, url: item.url!, verifiedAnalysis: verified.has(item.key) }));
      const submissions = await db.select({ key: cfSubmissions.problemKey, verdict: cfSubmissions.verdict, createdAt: cfSubmissions.createdAt, problemRating: cfSubmissions.problemRating })
        .from(cfSubmissions).where(eq(cfSubmissions.profileId, profile.id));
      const cfSolved = new Set(submissions.filter(item => item.verdict === "OK" && item.key).map(item => item.key!));
      const cfAttempted = new Set(submissions.filter(item => item.key).map(item => item.key!));
      let ranker;
      if (strategyFor(userId, options.recommender) === "skill") {
        const fitted = await studentSkill(profile, submissions, all, options.priors!);
        ranker = stretchRanker(fitted.state, options.priors!, fitted.rating, goal.targetRating);
      }
      const { rows: [focusRow] } = await pool.query<{ focus_tags: string[] }>("select focus_tags from training_goals where user_id=$1", [userId]);
      const recommendation = recommendDay({ goal, day: today, override, currentRating: profile.rating,
        candidates, history: all.map(past), cfSolved, cfAttempted, ranker, focusTags: focusRow?.focus_tags ?? [] });
      await db.transaction(async tx => {
        await tx.insert(trainingDays).values({ userId, day: today, capacityMinutes: recommendation.capacityMinutes,
          band: recommendation.currentBand, generatedAt: now() }).onConflictDoUpdate({ target: [trainingDays.userId, trainingDays.day],
          set: { capacityMinutes: recommendation.capacityMinutes, band: recommendation.currentBand } });
        const todayRows = all.filter(item => item.day === today);
        const activeRows = todayRows.filter(item => !["postponed", "rescheduled"].includes(item.status));
        let reserved = activeRows.reduce((sum, item) => sum + item.plannedMinutes, 0);
        // An availability decrease removes future pending work first. Active or
        // already completed time is reported as an explicit overrun instead.
        const limit = recommendation.targetMinutes;
        for (const item of [...activeRows].filter(item => item.status === "pending").sort((a, b) => b.priority - a.priority)) {
          if (reserved <= limit) break;
          const reduced = item.plannedMinutes - (reserved - limit);
          if (reduced >= 15) {
            await tx.update(trainingAssignments).set({ plannedMinutes: reduced,
              thinkingBudgetMinutes: Math.min(reduced, item.thinkingBudgetMinutes) }).where(eq(trainingAssignments.id, item.id));
            reserved = limit;
          } else {
            await tx.update(trainingAssignments).set({ status: "postponed" }).where(eq(trainingAssignments.id, item.id));
            reserved -= item.plannedMinutes;
          }
        }
        if (!existingDay || existingDay.capacityMinutes < recommendation.capacityMinutes) {
          for (const item of todayRows.filter(row => row.status === "postponed").sort((a, b) => a.priority - b.priority)) {
            const available = limit - reserved;
            if (available < 15) break;
            const plannedMinutes = Math.min(item.plannedMinutes, available);
            await tx.update(trainingAssignments).set({ status: "pending", plannedMinutes,
              thinkingBudgetMinutes: Math.min(plannedMinutes, item.thinkingBudgetMinutes) }).where(eq(trainingAssignments.id, item.id));
            reserved += plannedMinutes;
          }
        }
        if (existingDay && existingDay.capacityMinutes >= recommendation.capacityMinutes && todayRows.length > 0) return;
        const existingKeys = new Set(todayRows.map(item => item.problemKey));
        const newItems = recommendation.assignments.filter(item => !existingKeys.has(item.problemKey));
        let nextPriority = todayRows.length + 1;
        for (const item of newItems) {
          if (nextPriority > 3) break;
          if (reserved + item.plannedMinutes > recommendation.capacityMinutes || reserved + item.plannedMinutes > recommendation.targetMinutes) continue;
          const prior = item.carryFromId ? all.find(row => row.id === item.carryFromId && row.userId === userId) : null;
          if (prior) await tx.update(trainingAssignments).set({ status: "rescheduled", segmentStartedAt: null }).where(eq(trainingAssignments.id, prior.id));
          await tx.insert(trainingAssignments).values({ userId, day: today, problemKey: item.problemKey, carryFromId: prior?.id ?? null,
            rating: item.rating, purpose: item.purpose, priority: nextPriority++, plannedMinutes: item.plannedMinutes,
            strategy: item.strategy ?? "rules", reason: item.reason ?? null,
            thinkingBudgetMinutes: item.thinkingBudgetMinutes, observation: prior?.observation ?? null,
            firstObservationAt: prior?.firstObservationAt ?? null, firstObservationThinkingMs: prior?.firstObservationThinkingMs ?? null,
            hintUsed: prior?.hintUsed ?? false, editorialUsed: prior?.editorialUsed ?? false });
          reserved += item.plannedMinutes;
        }
        await tx.update(trainingAssignments).set({ status: "postponed" }).where(and(eq(trainingAssignments.userId, userId),
          sql`${trainingAssignments.day} < ${today}`, inArray(trainingAssignments.status, ["pending", "unfinished"])));
      });
      return overview(userId);
    } finally { await lock.query("select pg_advisory_unlock(hashtextextended($1, 0))", [key]).catch(() => {}); lock.release(); }
  }
  async function event(userId: number, assignmentId: number, input: TrainingEvent) {
    const lock = await pool.connect();
    const key = `training:${userId}`;
    try {
      await lock.query("select pg_advisory_lock(hashtextextended($1, 0))", [key]);
      const goalRow = await goalFor(userId);
      if (!goalRow) throw new HttpError(409, "Set a training goal first");
      const today = localDay(now(), goalRow.timeZone);
      const changed = await db.transaction(async tx => {
        const [row] = await tx.select().from(trainingAssignments)
          .where(and(eq(trainingAssignments.id, assignmentId), eq(trainingAssignments.userId, userId))).for("update");
        if (!row) throw new HttpError(404, "Assignment not found");
        if (row.day !== today) throw new HttpError(409, "This assignment belongs to another day; plan today's work to resume it");
        const patch = applyTimerEvent(row, input, now());
        if (!Object.keys(patch).length) return row;
        const [updated] = await tx.update(trainingAssignments).set(patch).where(eq(trainingAssignments.id, assignmentId)).returning();
        return updated;
      });
      return { ...changed, ...projectTimer(changed, now()) };
    } finally { await lock.query("select pg_advisory_unlock(hashtextextended($1, 0))", [key]).catch(() => {}); lock.release(); }
  }
  async function history(userId: number, beforeId?: number, limit = 50) {
    const filter = beforeId ? and(eq(trainingAssignments.userId, userId), lt(trainingAssignments.id, beforeId)) : eq(trainingAssignments.userId, userId);
    return db.select({ assignment: trainingAssignments, name: cfProblems.name, url: cfProblems.url })
      .from(trainingAssignments).innerJoin(cfProblems, eq(trainingAssignments.problemKey, cfProblems.key))
      .where(filter).orderBy(desc(trainingAssignments.id)).limit(limit);
  }
  return { overview, goalTrack, setGoal, setDayOverride, planToday, event, history, goalOdds, skillProfile, pool };
}
