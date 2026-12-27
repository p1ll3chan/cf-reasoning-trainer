import { sql } from "drizzle-orm";
import { pgTable, serial, text, integer, bigint, boolean, doublePrecision, timestamp, varchar, json, jsonb, uuid, date, check, index, uniqueIndex, primaryKey } from "drizzle-orm/pg-core";
import { customType, type AnyPgColumn } from "drizzle-orm/pg-core";
import { CLUB_ROLES } from "../../shared/clubs";
import { TRAINING_RATING_RANGE } from "../../shared/ratings";

const [TRAINING_LOW, TRAINING_HIGH] = TRAINING_RATING_RANGE.map(value => sql.raw(String(value)));

export const projectIdentity = pgTable("project_identity", {
  id: integer("id").primaryKey(), app: text("app").notNull(), instanceId: uuid("instance_id").notNull(),
}, table => [check("identity_singleton", sql`${table.id} = 1`)]);
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: varchar("username", { length: 32 }).notNull().unique(),
  name: varchar("name", { length: 80 }).notNull(),
  email: varchar("email", { length: 254 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  // U7 appearance: accent, wallpaper and light/dark mode names from shared/appearance.ts, validated on write.
  appearance: jsonb("appearance").$type<{ accent?: string; wallpaper?: string; mode?: string }>().default({}).notNull(),
  // C7 (D59): chosen at sign-up on the student or faculty pages and fixed afterwards. Faculty accounts create
  // clubs and mentor; student accounts practise. Self-declared, so it never grants access by itself.
  accountType: varchar("account_type", { length: 16 }).default("student").notNull(),
  /** Set by a password reset; sessions that began earlier are refused. */
  passwordChangedAt: timestamp("password_changed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [check("users_account_type", sql`${table.accountType} in ('student','faculty')`)]);
/** Password reset links: only a SHA-256 of each secret. Rows are kept for a day to count how many were sent. */
export const passwordResets = pgTable("password_resets", {
  id: serial("id").primaryKey(), userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("password_resets_user_idx").on(table.userId)]);
export const sessions = pgTable("sessions", {
  sid: varchar("sid").primaryKey(), sess: json("sess").notNull(),
  expire: timestamp("expire", { precision: 6, withTimezone: true }).notNull(),
}, table => [index("sessions_expire_idx").on(table.expire)]);
export const notes = pgTable("training_notes", {
  id: serial("id").primaryKey(), userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 100 }).notNull(), body: varchar("body", { length: 2000 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("training_notes_user_idx").on(table.userId), check("note_title_nonempty", sql`length(trim(${table.title})) > 0`)]);

// The shared Codeforces metadata is independent of any account. Tags, statements,
// editorials and source code are intentionally absent from this schema.
export const cfContests = pgTable("cf_contests", {
  id: integer("id").primaryKey(), name: text("name").notNull(),
  type: varchar("type", { length: 16 }).notNull(), phase: varchar("phase", { length: 32 }).notNull(),
  startAt: timestamp("start_at", { withTimezone: true }), durationSeconds: integer("duration_seconds").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [check("cf_contest_duration_nonnegative", sql`${table.durationSeconds} >= 0`)]);

export const cfProblems = pgTable("cf_problems", {
  key: varchar("key", { length: 128 }).primaryKey(),
  contestId: integer("contest_id"), problemsetName: varchar("problemset_name", { length: 64 }),
  index: varchar("problem_index", { length: 32 }).notNull(), name: text("name").notNull(),
  type: varchar("type", { length: 32 }).notNull(), rating: integer("rating"),
  points: doublePrecision("points"), solvedCount: integer("solved_count"),
  url: text("url"), inProblemset: boolean("in_problemset").default(false).notNull(),
  // Codeforces tags (C2): used by the skill model and mentor views, never as LLM analysis input.
  tags: text("tags").array().default(sql`'{}'::text[]`).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index("cf_problems_training_idx").on(table.inProblemset, table.rating, table.key),
  index("cf_problems_contest_idx").on(table.contestId),
  check("cf_problem_rating_nonnegative", sql`${table.rating} IS NULL OR ${table.rating} >= 0`),
  check("cf_problem_solved_nonnegative", sql`${table.solvedCount} IS NULL OR ${table.solvedCount} >= 0`),
]);

export const cfCatalogState = pgTable("cf_catalog_state", {
  id: integer("id").primaryKey(), refreshedAt: timestamp("refreshed_at", { withTimezone: true }),
  lastError: varchar("last_error", { length: 32 }),
}, table => [check("cf_catalog_state_singleton", sql`${table.id} = 1`)]);

export const cfApiGate = pgTable("cf_api_gate", {
  id: integer("id").primaryKey(), nextAllowedAt: timestamp("next_allowed_at", { withTimezone: true }).notNull(),
}, table => [check("cf_api_gate_singleton", sql`${table.id} = 1`)]);

// A user may keep old public-handle imports privately while changing the active
// handle. Linking a public handle does not verify ownership of that CF account.
export const cfProfiles = pgTable("user_cf_profiles", {
  id: serial("id").primaryKey(), userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  handle: varchar("handle", { length: 32 }).notNull(), handleLower: varchar("handle_lower", { length: 32 }).notNull(),
  active: boolean("active").default(false).notNull(), rating: integer("rating"), maxRating: integer("max_rating"),
  maxSubmissionId: bigint("max_submission_id", { mode: "number" }), historyComplete: boolean("history_complete").default(false).notNull(),
  lastAttemptAt: timestamp("last_attempt_at", { withTimezone: true }),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  lastFullSyncedAt: timestamp("last_full_synced_at", { withTimezone: true }),
  lastError: varchar("last_error", { length: 32 }),
}, table => [
  uniqueIndex("user_cf_profiles_handle_idx").on(table.userId, table.handleLower),
  uniqueIndex("user_cf_profiles_active_idx").on(table.userId).where(sql`${table.active} = true`),
  index("user_cf_profiles_user_idx").on(table.userId),
]);

export const cfRatingChanges = pgTable("user_cf_rating_changes", {
  profileId: integer("profile_id").notNull().references(() => cfProfiles.id, { onDelete: "cascade" }),
  contestId: integer("contest_id").notNull(), contestName: text("contest_name").notNull(),
  rank: integer("rank").notNull(), oldRating: integer("old_rating").notNull(), newRating: integer("new_rating").notNull(),
  updatedAt: timestamp("rating_update_at", { withTimezone: true }).notNull(),
}, table => [primaryKey({ columns: [table.profileId, table.contestId] }), index("user_cf_rating_profile_time_idx").on(table.profileId, table.updatedAt)]);

// Every public submission is retained, including repeated attempts, missing
// ratings, out-of-range ratings and verdict changes. No source-code field exists.
export const cfSubmissions = pgTable("user_cf_submissions", {
  profileId: integer("profile_id").notNull().references(() => cfProfiles.id, { onDelete: "cascade" }),
  submissionId: bigint("submission_id", { mode: "number" }).notNull(),
  problemKey: varchar("problem_key", { length: 128 }), contestId: integer("contest_id"),
  problemContestId: integer("problem_contest_id"), problemsetName: varchar("problemset_name", { length: 64 }),
  problemIndex: varchar("problem_index", { length: 32 }).notNull(), problemName: text("problem_name").notNull(),
  problemRating: integer("problem_rating"), problemType: varchar("problem_type", { length: 32 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  relativeTimeSeconds: integer("relative_time_seconds"), partyStartAt: timestamp("party_start_at", { withTimezone: true }),
  participantType: varchar("participant_type", { length: 32 }).notNull(),
  verdict: varchar("verdict", { length: 40 }), language: varchar("language", { length: 100 }).notNull(),
  testset: varchar("testset", { length: 32 }).notNull(), passedTestCount: integer("passed_test_count").notNull(),
  timeConsumedMillis: integer("time_consumed_millis").notNull(), memoryConsumedBytes: bigint("memory_consumed_bytes", { mode: "number" }).notNull(),
}, table => [
  primaryKey({ columns: [table.profileId, table.submissionId] }),
  index("user_cf_submissions_time_idx").on(table.profileId, table.submissionId),
  index("user_cf_submissions_problem_idx").on(table.profileId, table.problemKey, table.createdAt),
  index("user_cf_submissions_contest_idx").on(table.profileId, table.contestId),
]);

// Training goals, day overrides and activity are private to one local account.
// All time spent here is explicitly recorded by the user; CF judge timestamps
// are never used as a substitute for practice timer measurements.
export const trainingGoals = pgTable("training_goals", {
  userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  targetRating: integer("target_rating").notNull(), deadline: date("deadline", { mode: "string" }).notNull(),
  dailyMinutes: integer("daily_minutes").notNull(), trainingDays: jsonb("training_days").$type<number[]>().notNull(),
  intensity: varchar("intensity", { length: 16 }).notNull(), focus: varchar("focus", { length: 24 }).notNull(),
  progression: varchar("progression", { length: 16 }).notNull(), timeZone: varchar("time_zone", { length: 64 }).notNull(),
  // U7: Codeforces tags the student wants more of; the planner and focus sets prefer them.
  focusTags: jsonb("focus_tags").$type<string[]>().default([]).notNull(),
  // When the target or deadline last changed (not the minutes or days), so Progress can compare the odds since then.
  targetSetAt: timestamp("target_set_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  check("training_target_range", sql`${table.targetRating} between ${TRAINING_LOW} and ${TRAINING_HIGH}`),
  check("training_daily_minutes_range", sql`${table.dailyMinutes} between 15 and 600`),
  check("training_intensity_valid", sql`${table.intensity} in ('light','standard','intense')`),
  check("training_focus_valid", sql`${table.focus} in ('growth','speed','weakness','balanced')`),
  check("training_progression_valid", sql`${table.progression} in ('strict-band','adaptive')`),
]);

export const trainingDayOverrides = pgTable("training_day_overrides", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(), minutes: integer("minutes").notNull(),
  kind: varchar("kind", { length: 16 }).notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.day] }),
  check("training_override_minutes_range", sql`${table.minutes} between 0 and 600`),
  check("training_override_kind_valid", sql`${table.kind} in ('break','recovery','custom')`),
]);

export const trainingDays = pgTable("training_days", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  capacityMinutes: integer("capacity_minutes").notNull(), band: integer("band").notNull(),
  generatedAt: timestamp("generated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.day] }),
  index("training_days_user_day_idx").on(table.userId, table.day),
  check("training_day_capacity_range", sql`${table.capacityMinutes} between 0 and 600`),
  check("training_day_band_range", sql`${table.band} between ${TRAINING_LOW} and ${TRAINING_HIGH}`),
]);

// C1 clubs (docs/CLUB_PLATFORM_PLAN.md D9-D32). Roles live only on memberships, never on
// users. Removing a member deletes only the membership (D18): their assignments and
// comments stay, visible only through a current membership. Deleting a club cascades.
export const clubs = pgTable("clubs", {
  id: serial("id").primaryKey(), name: varchar("name", { length: 80 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [check("club_name_nonempty", sql`length(trim(${table.name})) > 0`)]);
export const clubMemberships = pgTable("club_memberships", {
  clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: varchar("role", { length: 8 }).notNull(),
  // U5: members choose to appear on their club's consistency leaderboard (off until they opt in).
  onLeaderboard: boolean("on_leaderboard").default(false).notNull(),
  // C7 (D61): a student the staff made club lead. Still a student everywhere; also sees the lead activity view.
  isLead: boolean("is_lead").default(false).notNull(),
  joinedAt: timestamp("joined_at", { withTimezone: true }).defaultNow().notNull(),
  // C13: the newest club announcement this member has been shown.
  announcementSeenId: integer("announcement_seen_id").default(0).notNull(),
  // Show this member as online to the club (off until they turn it on).
  shareOnline: boolean("share_online").default(false).notNull(),
}, table => [
  primaryKey({ columns: [table.clubId, table.userId] }),
  index("club_memberships_user_idx").on(table.userId),
  // Derived from the one role list in shared/clubs.ts.
  check("club_membership_role_check", sql`${table.role} in (${sql.raw(CLUB_ROLES.map(role => `'${role}'`).join(","))})`),
  check("club_membership_lead_is_student", sql`not ${table.isLead} or ${table.role} = 'student'`),
]);
// Codes are stored only as sha256 hashes (D13); the plain code is shown once at creation (D28).
export const clubInvites = pgTable("club_invites", {
  id: serial("id").primaryKey(), clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  codeHash: varchar("code_hash", { length: 64 }).notNull().unique(),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }), revokedAt: timestamp("revoked_at", { withTimezone: true }),
  // C7 (D60): student codes are for student accounts; mentor codes (owner-issued) for faculty accounts only.
  role: varchar("role", { length: 8 }).default("student").notNull(),
}, table => [index("club_invites_club_idx").on(table.clubId), check("club_invite_role", sql`${table.role} in ('student','mentor')`)]);
export const clubAssignments = pgTable("club_assignments", {
  id: serial("id").primaryKey(), clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  mentorId: integer("mentor_id").references(() => users.id, { onDelete: "set null" }),
  studentId: integer("student_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  problemKey: varchar("problem_key", { length: 128 }).notNull().references(() => cfProblems.key),
  note: varchar("note", { length: 500 }), dueOn: date("due_on", { mode: "string" }),
  // Set when the student ticks it; an imported accepted submission also counts as done (D17).
  doneAt: timestamp("done_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("club_assignments_student_idx").on(table.clubId, table.studentId, table.dueOn)]);
export const clubAssignmentComments = pgTable("club_assignment_comments", {
  id: serial("id").primaryKey(),
  assignmentId: integer("assignment_id").notNull().references(() => clubAssignments.id, { onDelete: "cascade" }),
  authorId: integer("author_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  body: varchar("body", { length: 2000 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index("club_assignment_comments_thread_idx").on(table.assignmentId, table.createdAt, table.id),
  check("club_comment_nonempty", sql`length(trim(${table.body})) > 0`),
]);
// Per-user "new comments" marker for an assignment thread (D32).
export const clubAssignmentReads = pgTable("club_assignment_reads", {
  assignmentId: integer("assignment_id").notNull().references(() => clubAssignments.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull(),
}, table => [primaryKey({ columns: [table.assignmentId, table.userId] })]);

// C3 problem sheets (docs/CLUB_PLATFORM_PLAN.md D36-D43). A sheet belongs to one account; sharing
// sets club_id. Who may see it is decided at read time (the sharer must still be staff of that club),
// so leaving or demotion needs no cleanup writes (A3, OV5). Items are fixed after upload (D42).
export const sheets = pgTable("sheets", {
  id: serial("id").primaryKey(),
  ownerId: integer("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 120 }).notNull(),
  sourceName: varchar("source_name", { length: 200 }).default("").notNull(),
  // U6 gallery look: names from shared/sheet-style.ts.
  color: varchar("color", { length: 16 }).default("paper").notNull(),
  wallpaper: varchar("wallpaper", { length: 16 }).default("none").notNull(),
  sticker: varchar("sticker", { length: 16 }).default("").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("sheets_owner_idx").on(table.ownerId)]);
// The clubs a sheet is tagged with (C11). Members see it while its owner is still staff in that club.
export const sheetClubs = pgTable("sheet_clubs", {
  sheetId: integer("sheet_id").notNull().references(() => sheets.id, { onDelete: "cascade" }),
  clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
}, table => [primaryKey({ columns: [table.sheetId, table.clubId] }), index("sheet_clubs_club_idx").on(table.clubId)]);

// Codeforces items keep contest id and index and are resolved against cf_problems when read (OV9).
export const sheetItems = pgTable("sheet_items", {
  id: serial("id").primaryKey(),
  sheetId: integer("sheet_id").notNull().references(() => sheets.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  url: varchar("url", { length: 500 }).notNull(),
  title: varchar("title", { length: 200 }).notNull(),
  note: varchar("note", { length: 500 }),
  contestId: integer("contest_id"),
  problemIndex: varchar("problem_index", { length: 8 }),
}, table => [
  uniqueIndex("sheet_items_position_idx").on(table.sheetId, table.position),
  uniqueIndex("sheet_items_url_idx").on(table.sheetId, table.url),
  check("sheet_item_position_range", sql`${table.position} between 1 and 500`),
  check("sheet_item_cf_pair", sql`(${table.contestId} is null) = (${table.problemIndex} is null)`),
]);

// A student's own tick-off; the first tick time is kept (OV14).
export const sheetItemChecks = pgTable("sheet_item_checks", {
  itemId: integer("item_id").notNull().references(() => sheetItems.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  checkedAt: timestamp("checked_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.itemId, table.userId] }), index("sheet_item_checks_user_idx").on(table.userId, table.checkedAt)]);

export const trainingAssignments = pgTable("training_assignments", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  problemKey: varchar("problem_key", { length: 128 }).notNull().references(() => cfProblems.key),
  carryFromId: integer("carry_from_id").references((): AnyPgColumn => trainingAssignments.id),
  rating: integer("rating").notNull(), purpose: varchar("purpose", { length: 24 }).notNull(),
  priority: integer("priority").notNull(), plannedMinutes: integer("planned_minutes").notNull(),
  thinkingBudgetMinutes: integer("thinking_budget_minutes").notNull(),
  status: varchar("status", { length: 24 }).default("pending").notNull(),
  outcome: varchar("outcome", { length: 24 }), independent: boolean("independent"),
  hintUsed: boolean("hint_used").default(false).notNull(), editorialUsed: boolean("editorial_used").default(false).notNull(),
  observation: varchar("observation", { length: 2000 }), firstObservationAt: timestamp("first_observation_at", { withTimezone: true }),
  firstObservationThinkingMs: bigint("first_observation_thinking_ms", { mode: "number" }),
  thinkingMs: bigint("thinking_ms", { mode: "number" }).default(0).notNull(),
  pausedMs: bigint("paused_ms", { mode: "number" }).default(0).notNull(),
  implementationMs: bigint("implementation_ms", { mode: "number" }).default(0).notNull(),
  segmentStartedAt: timestamp("segment_started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  // C2 (R10, R17): which recommender chose the problem and, for skill picks, why. Shown to the student only (R7).
  strategy: varchar("strategy", { length: 8 }).default("rules").notNull(), reason: varchar("reason", { length: 300 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  uniqueIndex("training_assignments_user_day_problem_idx").on(table.userId, table.day, table.problemKey),
  index("training_assignments_user_status_idx").on(table.userId, table.status, table.day),
  index("training_assignments_user_problem_idx").on(table.userId, table.problemKey, table.day),
  check("training_assignment_rating_range", sql`${table.rating} between ${TRAINING_LOW} and ${TRAINING_HIGH}`),
  check("training_assignment_strategy_valid", sql`${table.strategy} in ('rules','skill')`),
  check("training_assignment_budget_range", sql`${table.plannedMinutes} between 1 and 600 and ${table.thinkingBudgetMinutes} between 1 and ${table.plannedMinutes}`),
  check("training_assignment_time_nonnegative", sql`${table.thinkingMs} >= 0 and ${table.pausedMs} >= 0 and ${table.implementationMs} >= 0`),
  check("training_independent_help_exclusive", sql`not (${table.independent} = true and (${table.hintUsed} = true or ${table.editorialUsed} = true))`),
]);

// Phase 4B knowledge is global only when its source grant permits sharing.
// Codeforces metadata does not itself authorize statement processing.
export const problemStatements = pgTable("problem_statements", {
  id: uuid("id").primaryKey().defaultRandom(),
  problemKey: varchar("problem_key", { length: 128 }).notNull().references(() => cfProblems.key),
  ownerId: integer("owner_id").references(() => users.id, { onDelete: "cascade" }),
  scope: varchar("scope", { length: 16 }).notNull(), locale: varchar("locale", { length: 40 }).notNull(),
  sourceKind: varchar("source_kind", { length: 32 }).notNull(), sourceRef: text("source_ref").notNull(),
  grantRef: text("grant_ref").notNull(), attribution: text("attribution").notNull(),
  processingAllowed: boolean("processing_allowed").notNull(), sharingAllowed: boolean("sharing_allowed").notNull(),
  contentHash: varchar("content_hash", { length: 64 }).notNull(),
  content: jsonb("content").notNull(),
  approvedAt: timestamp("approved_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  uniqueIndex("problem_statements_version_idx").on(table.problemKey, table.contentHash, table.grantRef),
  index("problem_statements_problem_idx").on(table.problemKey, table.createdAt),
  check("problem_statements_scope_check", sql`(${table.scope} = 'shared' and ${table.ownerId} is null) or (${table.scope} = 'private' and ${table.ownerId} is not null)`),
  check("problem_statements_sharing_check", sql`not ${table.sharingAllowed} or ${table.scope} = 'shared'`),
]);

// Phase 4.5: metadata imported from the pinned open-r1/codeforces dataset.
// Statement text lives in problem_statements (source_kind licensed-dataset).
export const datasetProblems = pgTable("dataset_problems", {
  problemKey: varchar("problem_key", { length: 128 }).primaryKey().references(() => cfProblems.key),
  datasetRef: text("dataset_ref").notNull(), datasetId: varchar("dataset_id", { length: 64 }).notNull(),
  split: varchar("split", { length: 16 }).notNull(),
  timeLimitMs: integer("time_limit_ms"), memoryLimitMb: integer("memory_limit_mb"),
  checkerRequired: boolean("checker_required").notNull(),
  officialTestsComplete: boolean("official_tests_complete").notNull(),
  generatedTestsCount: integer("generated_tests_count").default(0).notNull(),
  // The exact statement version this dataset revision maps to (0008).
  statementId: uuid("statement_id").references(() => problemStatements.id),
  importedAt: timestamp("imported_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  check("dataset_problems_split_check", sql`${table.split} in ('train', 'test')`),
  check("dataset_problems_generated_nonnegative", sql`${table.generatedTestsCount} >= 0`),
  index("dataset_problems_statement_id_idx").on(table.statementId),
]);

// Test inputs/outputs used only by the sandboxed runner, never by analysis prompts.
export const problemTestSets = pgTable("problem_test_sets", {
  id: uuid("id").primaryKey().defaultRandom(),
  problemKey: varchar("problem_key", { length: 128 }).notNull().references(() => cfProblems.key),
  datasetRef: text("dataset_ref").notNull(), source: varchar("source", { length: 32 }).notNull(),
  complete: boolean("complete").notNull(), testCount: integer("test_count").notNull(),
  totalBytes: integer("total_bytes").notNull(), testsHash: varchar("tests_hash", { length: 64 }).notNull(),
  tests: jsonb("tests").notNull(),
  // Only the current set may be judged against; older or superseded sets stay for history (0008).
  isCurrent: boolean("is_current").default(false).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  uniqueIndex("problem_test_sets_version_idx").on(table.problemKey, table.testsHash),
  uniqueIndex("problem_test_sets_current_idx").on(table.problemKey).where(sql`${table.isCurrent}`),
  check("problem_test_sets_source_check", sql`${table.source} in ('official', 'official+generated-sample')`),
  check("problem_test_sets_count_positive", sql`${table.testCount} > 0`),
  check("problem_test_sets_size_cap", sql`${table.totalBytes} between 1 and 8388608`),
]);

// Quarantined: readable only by the evaluation module and the post-attempt
// debrief route (CEO-1). Never an analysis input (AGENTS.md).
export const problemEditorials = pgTable("problem_editorials", {
  problemKey: varchar("problem_key", { length: 128 }).primaryKey().references(() => cfProblems.key),
  datasetRef: text("dataset_ref").notNull(), editorial: text("editorial"), tags: jsonb("tags").notNull(),
  importedAt: timestamp("imported_at", { withTimezone: true }).defaultNow().notNull(),
});

export const datasetImportRuns = pgTable("dataset_import_runs", {
  id: uuid("id").primaryKey().defaultRandom(), datasetRef: text("dataset_ref").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true }).notNull(), report: jsonb("report").notNull(),
});

export const analysisBatches = pgTable("analysis_batches", {
  id: uuid("id").primaryKey().defaultRandom(), planHash: varchar("plan_hash", { length: 64 }).notNull().unique(),
  mode: varchar("mode", { length: 8 }).notNull(), status: varchar("status", { length: 24 }).default("queued").notNull(),
  plan: jsonb("plan").notNull(), approval: jsonb("approval"), budgetMicroUsd: bigint("budget_micro_usd", { mode: "number" }).notNull(),
  elapsedMs: bigint("elapsed_ms", { mode: "number" }).default(0).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [check("analysis_batch_mode", sql`${t.mode} in ('mock','live')`), check("analysis_batch_budget", sql`${t.budgetMicroUsd} >= 0`)]);
export const analysisJobs = pgTable("analysis_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  statementId: uuid("statement_id").notNull().references(() => problemStatements.id),
  batchId: uuid("batch_id").references(() => analysisBatches.id), derivation: jsonb("derivation"),
  analysisKey: varchar("analysis_key", { length: 64 }).notNull().unique(),
  status: varchar("status", { length: 24 }).notNull().default("queued"),
  mode: varchar("mode", { length: 8 }).notNull(), tier: varchar("tier", { length: 8 }).notNull(),
  modelId: varchar("model_id", { length: 128 }).notNull(),
  promptVersion: varchar("prompt_version", { length: 64 }).notNull(), promptHash: varchar("prompt_hash", { length: 64 }).notNull(),
  schemaVersion: varchar("schema_version", { length: 64 }).notNull(),
  attempts: integer("attempts").notNull().default(0), maxAttempts: integer("max_attempts").notNull(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }).defaultNow().notNull(),
  errorCode: varchar("error_code", { length: 48 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index("analysis_jobs_claim_idx").on(table.status, table.nextRunAt, table.leaseUntil),
  check("analysis_jobs_status_check", sql`${table.status} in ('queued','running','completed','failed','blocked')`),
  check("analysis_jobs_attempts_check", sql`${table.attempts} between 0 and ${table.maxAttempts} and ${table.maxAttempts} between 1 and 5`),
  check("analysis_jobs_mode_check", sql`${table.mode} in ('mock','live') and ${table.tier} in ('standard','strong')`),
]);

export const analysisBatchItems = pgTable("analysis_batch_items", {
  batchId: uuid("batch_id").notNull().references(() => analysisBatches.id),
  problemKey: varchar("problem_key", { length: 128 }).notNull().references(() => cfProblems.key),
  statementId: uuid("statement_id").notNull().references(() => problemStatements.id),
  jobId: uuid("job_id").references(() => analysisJobs.id), status: varchar("status", { length: 24 }).default("pending").notNull(), errorCode: varchar("error_code", { length: 64 }),
}, t => [primaryKey({ columns: [t.batchId, t.problemKey] }), index("batch_items_job").on(t.jobId)]);

export const analysisVersions = pgTable("reasoning_analysis_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  jobId: uuid("job_id").notNull().unique().references(() => analysisJobs.id),
  statementId: uuid("statement_id").notNull().references(() => problemStatements.id),
  problemKey: varchar("problem_key", { length: 128 }).notNull().references(() => cfProblems.key),
  candidateHash: varchar("candidate_hash", { length: 64 }).notNull(),
  candidate: jsonb("candidate").notNull(),
  status: varchar("status", { length: 24 }).notNull().default("unreviewed"),
  uncertainty: jsonb("uncertainty").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
}, table => [
  index("reasoning_versions_problem_status_idx").on(table.problemKey, table.status, table.createdAt),
  check("reasoning_versions_status_check", sql`${table.status} in ('unreviewed','tested','disputed','proof-reviewed','rejected')`),
]);

export const mathematicalDiscoveries = pgTable("mathematical_discoveries", {
  id: uuid("id").primaryKey().defaultRandom(), analysisId: uuid("analysis_id").notNull().references(() => analysisVersions.id, { onDelete: "cascade" }),
  localId: varchar("local_id", { length: 128 }).notNull(), kind: varchar("kind", { length: 20 }).notNull(),
  proposition: text("proposition").notNull(), details: jsonb("details").notNull(),
}, table => [uniqueIndex("math_discoveries_local_idx").on(table.analysisId, table.kind, table.localId),
  check("math_discoveries_kind_check", sql`${table.kind} in ('core','observation','bottleneck')`)]);

export const reasoningConcepts = pgTable("reasoning_concepts", {
  id: varchar("id", { length: 128 }).primaryKey(), facet: varchar("facet", { length: 40 }).notNull(),
  label: varchar("label", { length: 128 }).notNull(), definition: text("definition").notNull(),
  taxonomyVersion: varchar("taxonomy_version", { length: 48 }).notNull(),
  status: varchar("status", { length: 16 }).notNull().default("proposed"),
  reviewerRef: varchar("reviewer_ref", { length: 128 }),
}, table => [index("reasoning_concepts_facet_idx").on(table.facet, table.status),
  check("reasoning_concepts_status_check", sql`${table.status} in ('proposed','active','deprecated')`)]);

export const conceptRelationships = pgTable("reasoning_concept_relationships", {
  fromId: varchar("from_id", { length: 128 }).notNull().references(() => reasoningConcepts.id),
  toId: varchar("to_id", { length: 128 }).notNull().references(() => reasoningConcepts.id),
  kind: varchar("kind", { length: 24 }).notNull(), reviewerRef: varchar("reviewer_ref", { length: 128 }).notNull(),
}, table => [primaryKey({ columns: [table.fromId, table.toId, table.kind] }),
  check("reasoning_concept_relation_check", sql`${table.fromId} <> ${table.toId} and ${table.kind} in ('broader','prerequisite','related')`)]);

export const problemConcepts = pgTable("problem_concept_relationships", {
  problemKey: varchar("problem_key", { length: 128 }).notNull().references(() => cfProblems.key),
  conceptId: varchar("concept_id", { length: 128 }).notNull().references(() => reasoningConcepts.id),
  analysisId: uuid("analysis_id").notNull().references(() => analysisVersions.id, { onDelete: "cascade" }),
  evidenceLocalId: varchar("evidence_local_id", { length: 128 }).notNull(),
  reviewerRef: varchar("reviewer_ref", { length: 128 }).notNull(),
  weight: integer("weight").notNull().default(100),
}, table => [primaryKey({ columns: [table.problemKey, table.conceptId, table.analysisId, table.evidenceLocalId] }),
  index("problem_concepts_lookup_idx").on(table.conceptId, table.problemKey),
  index("problem_concepts_analysis_idx").on(table.analysisId),
  check("problem_concepts_weight", sql`${table.weight} between 1 and 100`)]);

export const verificationResults = pgTable("reasoning_verification_results", {
  id: uuid("id").primaryKey().defaultRandom(), analysisId: uuid("analysis_id").notNull().references(() => analysisVersions.id, { onDelete: "cascade" }),
  method: varchar("method", { length: 32 }).notNull(), outcome: varchar("outcome", { length: 20 }).notNull(),
  scope: text("scope").notNull(), evidence: jsonb("evidence").notNull(),
  actorRef: varchar("actor_ref", { length: 128 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("reasoning_verification_analysis_idx").on(table.analysisId, table.createdAt),
  // P1-c: at most one official-tests row per analysis hash and test set, even if two workers race.
  uniqueIndex("reasoning_verification_official_tests_idx").on(table.analysisId, sql`(${table.evidence}->>'analysisHash')`, sql`coalesce(${table.evidence}->>'testsHash','')`)
    .where(sql`${table.method} = 'official-tests'`),
  check("reasoning_verification_outcome_check", sql`${table.outcome} in ('pass','fail','inconclusive','unsupported')`)]);

// Phase 5A-0 (CEO-13): the model's reference solution, one per frozen analysis
// hash. Kept apart from the candidate so its hash and the critique stay bound.
export const reasoningSolutions = pgTable("reasoning_solutions", {
  id: uuid("id").primaryKey().defaultRandom(),
  analysisId: uuid("analysis_id").notNull().references(() => analysisVersions.id, { onDelete: "cascade" }),
  candidateHash: varchar("candidate_hash", { length: 64 }).notNull(),
  language: varchar("language", { length: 16 }).notNull(), source: text("source").notNull(),
  solutionHash: varchar("solution_hash", { length: 64 }).notNull(),
  promptVersion: varchar("prompt_version", { length: 64 }).notNull(), promptHash: varchar("prompt_hash", { length: 64 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  uniqueIndex("reasoning_solutions_analysis_idx").on(table.analysisId, table.candidateHash),
  check("reasoning_solutions_language_check", sql`${table.language} = 'cpp17'`),
]);

// Post-attempt debrief decisions, private to each account (review 2026-11-30, D3). They
// never change the shared concept mapping or tier; only the operator's reviewTraining does.
export const trainingDebriefDecisions = pgTable("training_debrief_decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  analysisId: uuid("analysis_id").notNull().references(() => analysisVersions.id, { onDelete: "cascade" }),
  analysisHash: varchar("analysis_hash", { length: 64 }).notNull(),
  decision: varchar("decision", { length: 8 }).notNull(), rationale: text("rationale").notNull(),
  concepts: jsonb("concepts").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index("training_debrief_decisions_user_idx").on(table.userId, table.analysisId, table.createdAt),
  check("training_debrief_decisions_decision_check", sql`${table.decision} in ('accept','reject')`),
]);

export const modelUsage = pgTable("reasoning_model_usage", {
  id: uuid("id").primaryKey().defaultRandom(), jobId: uuid("job_id").notNull().references(() => analysisJobs.id),
  role: varchar("role", { length: 16 }).notNull(), mode: varchar("mode", { length: 8 }).notNull(),
  modelId: varchar("model_id", { length: 128 }).notNull(), responseId: varchar("response_id", { length: 128 }),
  promptVersion: varchar("prompt_version", { length: 64 }).notNull(), promptHash: varchar("prompt_hash", { length: 64 }).notNull(),
  inputHash: varchar("input_hash", { length: 64 }).notNull(), outputHash: varchar("output_hash", { length: 64 }),
  status: varchar("status", { length: 20 }).notNull(), inputTokens: integer("input_tokens"), outputTokens: integer("output_tokens"),
  reservedMicroUsd: bigint("reserved_micro_usd", { mode: "number" }).notNull().default(0),
  actualMicroUsd: bigint("actual_micro_usd", { mode: "number" }),
  errorCode: varchar("error_code", { length: 48 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
}, table => [index("reasoning_usage_job_idx").on(table.jobId, table.createdAt),
  check("reasoning_usage_nonnegative", sql`${table.reservedMicroUsd} >= 0 and (${table.actualMicroUsd} is null or ${table.actualMicroUsd} >= 0)`)]);

// Operator-only evaluation records. Fixtures never enter published knowledge.
export const evaluationRuns = pgTable("math_evaluation_runs", {
  id: uuid("id").primaryKey().defaultRandom(), runKey: varchar("run_key", { length: 64 }).notNull().unique(),
  mode: varchar("mode", { length: 8 }).notNull(), status: varchar("status", { length: 16 }).default("queued").notNull(),
  manifest: jsonb("manifest").notNull(), plan: jsonb("plan").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [check("evaluation_run_mode", sql`${t.mode} in ('mock','live')`),
  check("evaluation_run_status", sql`${t.status} in ('queued','running','completed','blocked')`)]);
export const evaluationCases = pgTable("math_evaluation_cases", {
  id: uuid("id").primaryKey().defaultRandom(), runId: uuid("run_id").notNull().references(() => evaluationRuns.id),
  fixtureId: varchar("fixture_id", { length: 128 }).notNull(), arm: varchar("arm", { length: 32 }).notNull(),
  status: varchar("status", { length: 16 }).default("queued").notNull(), result: jsonb("result"),
  artifactHash: varchar("artifact_hash", { length: 64 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [uniqueIndex("evaluation_case_unique").on(t.runId, t.fixtureId, t.arm),
  check("evaluation_case_arm", sql`${t.arm} in ('standard','strong','standard-critique','selective')`),
  check("evaluation_case_status", sql`${t.status} in ('queued','running','completed','blocked')`)]);
export const evaluationCalls = pgTable("math_evaluation_calls", {
  id: uuid("id").primaryKey().defaultRandom(), caseId: uuid("case_id").notNull().references(() => evaluationCases.id),
  stage: varchar("stage", { length: 32 }).notNull(), attempt: integer("attempt").notNull(),
  mode: varchar("mode", { length: 8 }).notNull(), modelId: varchar("model_id", { length: 128 }).notNull(),
  returnedModelId: varchar("returned_model_id", { length: 128 }), responseId: varchar("response_id", { length: 128 }),
  promptVersion: varchar("prompt_version", { length: 64 }).notNull(), promptHash: varchar("prompt_hash", { length: 64 }).notNull(),
  inputHash: varchar("input_hash", { length: 64 }).notNull(), outputHash: varchar("output_hash", { length: 64 }), output: jsonb("output"),
  status: varchar("status", { length: 24 }).notNull(), errorCode: varchar("error_code", { length: 48 }),
  inputTokens: integer("input_tokens"), outputTokens: integer("output_tokens"), latencyMs: integer("latency_ms"),
  reservedMicroUsd: bigint("reserved_micro_usd", { mode: "number" }).notNull(), actualMicroUsd: bigint("actual_micro_usd", { mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [uniqueIndex("evaluation_call_attempt").on(t.caseId, t.stage, t.attempt),
  check("evaluation_call_limits", sql`${t.attempt} between 1 and 5 and ${t.reservedMicroUsd} >= 0 and (${t.actualMicroUsd} is null or ${t.actualMicroUsd} >= 0)`),
  check("evaluation_call_status", sql`${t.status} in ('reserved','completed','failed','usage-unknown','invalid-output')`)]);
export const evaluationReviews = pgTable("math_evaluation_reviews", {
  id: uuid("id").primaryKey().defaultRandom(), caseId: uuid("case_id").notNull().references(() => evaluationCases.id),
  reviewer: varchar("reviewer", { length: 128 }).notNull(), artifactHash: varchar("artifact_hash", { length: 64 }).notNull(),
  review: jsonb("review").notNull(), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, t => [uniqueIndex("evaluation_review_identity").on(t.caseId, t.reviewer, t.artifactHash)]);

// U1 contact form (D54). Stored for the team to read with `npm run contact`; no outbound email.
export const contactMessages = pgTable("contact_messages", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 100 }).notNull(),
  email: varchar("email", { length: 254 }).notNull(),
  role: varchar("role", { length: 16 }).notNull(),
  organization: varchar("organization", { length: 120 }).default("").notNull(),
  message: varchar("message", { length: 4000 }).notNull(),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index("contact_messages_created_idx").on(table.createdAt),
  check("contact_role_valid", sql`${table.role} in ('student','mentor','club_owner','other')`),
]);

// U2 practice workspace: one row per student and problem (code draft, Markdown notes, the samples they pasted).
export const practiceWorkspaces = pgTable("practice_workspaces", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  problemKey: varchar("problem_key", { length: 128 }).notNull(),
  source: text("source").default("").notNull(),
  notes: text("notes").default("").notNull(),
  samples: jsonb("samples").$type<Array<{ input: string; output: string }>>().default([]).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  primaryKey({ columns: [table.userId, table.problemKey] }),
  check("practice_source_size", sql`length(${table.source}) <= 65536`),
  check("practice_notes_size", sql`length(${table.notes}) <= 20000`),
]);

// U5 club world: chat, Blitz 1v1 races and club contests. Members only (access.ts).
export const clubMessages = pgTable("club_messages", {
  id: serial("id").primaryKey(),
  clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }),
  body: varchar("body", { length: 1000 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("club_messages_club_idx").on(table.clubId, table.id), check("club_message_nonempty", sql`length(trim(${table.body})) > 0`)]);

export const blitzMatches = pgTable("blitz_matches", {
  id: serial("id").primaryKey(),
  clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  challengerId: integer("challenger_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  opponentId: integer("opponent_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  rating: integer("rating").notNull(), minutes: integer("minutes").notNull(),
  problemKey: varchar("problem_key", { length: 128 }),
  status: varchar("status", { length: 12 }).default("pending").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true }), endsAt: timestamp("ends_at", { withTimezone: true }),
  winnerId: integer("winner_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index("blitz_club_idx").on(table.clubId, table.id),
  check("blitz_status_valid", sql`${table.status} in ('pending','active','finished','declined','cancelled')`),
  check("blitz_minutes_valid", sql`${table.minutes} between 10 and 120`),
  check("blitz_rating_valid", sql`${table.rating} between ${TRAINING_LOW} and ${TRAINING_HIGH}`),
  check("blitz_two_players", sql`${table.challengerId} <> ${table.opponentId}`),
]);

export const clubContests = pgTable("club_contests", {
  id: serial("id").primaryKey(),
  clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  title: varchar("title", { length: 120 }).notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  durationMinutes: integer("duration_minutes").notNull(),
  problemKeys: jsonb("problem_keys").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [
  index("club_contests_club_idx").on(table.clubId, table.startsAt),
  check("club_contest_duration", sql`${table.durationMinutes} between 15 and 600`),
]);

// C9 club calendar. Contests from the four sites are shared by all clubs; club_events belong to one club.
export const contestEvents = pgTable("contest_events", {
  source: varchar("source", { length: 16 }).notNull(), externalId: varchar("external_id", { length: 64 }).notNull(),
  name: varchar("name", { length: 200 }).notNull(), url: varchar("url", { length: 200 }).notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(), endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
}, table => [primaryKey({ columns: [table.source, table.externalId] }), index("contest_events_start_idx").on(table.startsAt),
  check("contest_event_source", sql`${table.source} in ('codeforces','atcoder','codechef','leetcode')`), check("contest_event_order", sql`${table.endsAt} > ${table.startsAt}`)]);
/** One row per site (added by the migration): when it was last tried and last loaded. */
export const contestSources = pgTable("contest_sources", {
  source: varchar("source", { length: 16 }).primaryKey(), attemptedAt: timestamp("attempted_at", { withTimezone: true }),
  refreshedAt: timestamp("refreshed_at", { withTimezone: true }), failing: boolean("failing").default(false).notNull(),
});
export const clubEvents = pgTable("club_events", {
  id: serial("id").primaryKey(), clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  kind: varchar("kind", { length: 16 }).notNull(), title: varchar("title", { length: 120 }).notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(), endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  location: varchar("location", { length: 200 }), link: varchar("link", { length: 500 }), details: varchar("details", { length: 1000 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("club_events_club_idx").on(table.clubId, table.startsAt), check("club_event_kind", sql`${table.kind} in ('meeting','event')`),
  check("club_event_order", sql`${table.endsAt} > ${table.startsAt}`), check("club_event_title", sql`length(trim(${table.title})) > 0`)]);

// C10 club library: links shared with one club. The same link can be in a club's library once.
export const clubLinks = pgTable("club_links", {
  id: serial("id").primaryKey(), clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  title: varchar("title", { length: 120 }).notNull(), url: varchar("url", { length: 500 }).notNull(),
  topic: varchar("topic", { length: 40 }), note: varchar("note", { length: 300 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [uniqueIndex("club_links_url_idx").on(table.clubId, table.url), check("club_link_url", sql`${table.url} ~ '^https?://'`),
  check("club_link_title", sql`length(trim(${table.title})) > 0`)]);

// C13 club announcements: shown at the top of the club page until top_until, or until deleted when it is null.
export const clubAnnouncements = pgTable("club_announcements", {
  id: serial("id").primaryKey(), clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  title: varchar("title", { length: 120 }).notNull(), body: varchar("body", { length: 2000 }),
  topUntil: timestamp("top_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("club_announcements_club_idx").on(table.clubId, table.id), check("club_announcement_title", sql`length(trim(${table.title})) > 0`)]);

// C12 blogs: titles, dates, links and preview pictures from the feeds listed in shared/blogs.ts. Post text is never stored.
export const blogSources = pgTable("blog_sources", {
  source: varchar("source", { length: 32 }).primaryKey(), attemptedAt: timestamp("attempted_at", { withTimezone: true }).defaultNow().notNull(),
  refreshedAt: timestamp("refreshed_at", { withTimezone: true }), failing: boolean("failing").default(false).notNull(),
});
export const blogPosts = pgTable("blog_posts", {
  source: varchar("source", { length: 32 }).notNull().references(() => blogSources.source, { onDelete: "cascade" }),
  url: varchar("url", { length: 500 }).notNull(), title: varchar("title", { length: 200 }).notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
  imageUrl: varchar("image_url", { length: 1000 }), imageKey: varchar("image_key", { length: 64 }),
}, table => [primaryKey({ columns: [table.source, table.url] }), index("blog_posts_image_idx").on(table.imageKey), check("blog_post_url", sql`${table.url} ~ '^https://'`)]);

// S1 Codeforces statements. A parsed statement of a finished problem never changes, so it is cached
// permanently (no TTL); steady-state traffic to Codeforces approaches zero. Images likewise.
const bytea = customType<{ data: Buffer }>({ dataType: () => "bytea" });
export const cfStatements = pgTable("cf_statements", {
  contestId: integer("contest_id").notNull(),
  problemIndex: varchar("problem_index", { length: 2 }).notNull(),
  payload: jsonb("payload").notNull(),
  retrievedAt: timestamp("retrieved_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.contestId, table.problemIndex] }),
  check("cf_statement_index", sql`${table.problemIndex} ~ '^[A-Z][0-9]?$'`)]);

// C8 (D65): statements a student's own browser captured from a Codeforces page they opened. Kept apart
// from cf_statements so a user-sent copy never replaces the server's cache, and shown only to its capturer.
export const cfStatementCaptures = pgTable("cf_statement_captures", {
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  contestId: integer("contest_id").notNull(),
  problemIndex: varchar("problem_index", { length: 2 }).notNull(),
  payload: jsonb("payload").notNull(),
  extensionVersion: varchar("extension_version", { length: 20 }).notNull(),
  capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [primaryKey({ columns: [table.userId, table.contestId, table.problemIndex] }),
  check("cf_statement_capture_index", sql`${table.problemIndex} ~ '^[A-Z][0-9]?$'`)]);

/** Preview pictures, by the sha-256 of their address. Fetched when first shown; removed once no saved post uses them. */
export const blogImages = pgTable("blog_images", {
  key: varchar("key", { length: 64 }).primaryKey(), contentType: varchar("content_type", { length: 100 }).notNull(), body: bytea("body").notNull(),
});

export const cfImages = pgTable("cf_images", {
  url: varchar("url", { length: 600 }).primaryKey(),
  contentType: varchar("content_type", { length: 100 }).notNull(),
  body: bytea("body").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [check("cf_image_size", sql`octet_length(${table.body}) <= 3145728`),
  check("cf_image_type", sql`${table.contentType} like 'image/%'`)]);

// S2 coach requests: a student sends a suggestion or request to their club's coaches; coaches get
// it in a weekly digest (the week it was sent ends) and answer it.
export const coachRequests = pgTable("coach_requests", {
  id: serial("id").primaryKey(),
  clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  studentId: integer("student_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 16 }).notNull(),
  problemKey: varchar("problem_key", { length: 128 }),
  body: varchar("body", { length: 2000 }).notNull(),
  reply: varchar("reply", { length: 4000 }),
  repliedBy: integer("replied_by").references(() => users.id, { onDelete: "set null" }),
  repliedAt: timestamp("replied_at", { withTimezone: true }),
  studentSeenAt: timestamp("student_seen_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [index("coach_requests_club_idx").on(table.clubId, table.createdAt), index("coach_requests_student_idx").on(table.studentId, table.createdAt),
  check("coach_request_kind", sql`${table.kind} in ('suggestion','request')`),
  check("coach_request_nonempty", sql`length(trim(${table.body})) > 0`),
  check("coach_request_reply", sql`(${table.reply} is null) = (${table.repliedAt} is null)`)]);

// C6: every paid OpenRouter call reserves its worst-case cost here before it is sent and is settled with the
// provider-reported cost afterwards. The spend cap counts settled costs, and full reservations for calls that
// are still open or whose outcome is unknown. Only "failed" (rejected before generation) counts as zero.
export const aiSpend = pgTable("ai_spend", {
  id: serial("id").primaryKey(),
  feature: varchar("feature", { length: 32 }).notNull(),
  model: varchar("model", { length: 128 }).notNull(),
  clubId: integer("club_id").references(() => clubs.id, { onDelete: "set null" }),
  reservedUsd: doublePrecision("reserved_usd").notNull(),
  costUsd: doublePrecision("cost_usd"),
  status: varchar("status", { length: 16 }).default("reserved").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  settledAt: timestamp("settled_at", { withTimezone: true }),
}, table => [index("ai_spend_club_idx").on(table.clubId, table.createdAt),
  check("ai_spend_status", sql`${table.status} in ('reserved','settled','failed','unknown')`),
  check("ai_spend_reserved_nonnegative", sql`${table.reservedUsd} >= 0`),
  check("ai_spend_cost_nonnegative", sql`${table.costUsd} IS NULL OR ${table.costUsd} >= 0`),
]);

// C6: AI-ranked resource recommendations, cached by a hash of everything the model saw (catalog version,
// model, scope and the student's or club's anonymous stats), so the same question is never paid for twice.
export const resourceRecommendations = pgTable("resource_recommendations", {
  id: serial("id").primaryKey(),
  clubId: integer("club_id").notNull().references(() => clubs.id, { onDelete: "cascade" }),
  studentId: integer("student_id").references(() => users.id, { onDelete: "cascade" }),
  inputsHash: varchar("inputs_hash", { length: 64 }).notNull(),
  model: varchar("model", { length: 128 }).notNull(),
  payload: jsonb("payload").notNull(),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, table => [uniqueIndex("resource_recommendations_key").on(table.clubId, table.inputsHash)]);
