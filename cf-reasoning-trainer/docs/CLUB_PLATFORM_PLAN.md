# CP Club Platform: restructure plan (2026-12-12)

## Goal

A platform for beginners who want to run a competitive programming club at their school or college, and to grow members' Codeforces ratings through effective practice.

- **Students** get daily Codeforces problems chosen for their target rating, their own problem sheets (uploaded from Excel), club contests, blitz matches and visible progress.
- **Mentors** see every student's performance, assign work, talk to students, and get AI recommendations for resources: books, camps and contests.
- **Codeforces is the main platform.** Problems, submissions and verdicts come from the official Codeforces API.

## Decisions (user, 2026-12-12)

| # | Decision | Rejected alternatives |
|---|---|---|
| D5 | Grow `cf-reasoning-trainer` into the club platform; re-implement the demo `my-code-sheet` features (mentor role, Excel sheets, contests) inside it | Restart from the demo |
| D6 | Club contests and blitz list Codeforces problems; students submit on Codeforces with their own accounts; scoring reads verdicts through the official API | VJudge-style remote judge with bot accounts; own judge with the bwrap sandbox |
| D7 | Daily recommendations come from a per-topic skill model (Elo/IRT logistic, P(solve) per student and tag) | Collaborative filtering first (possible later, on this model's data) |
| D8 | The LLM problem-analysis pipeline is frozen: code and tests stay, no new work, no paid pilot | Keep building it; remove it |

## What carries over

| Existing | Use in the club platform |
|---|---|
| Auth, sessions, CSRF, rate limits, migrations, 127 tests | Foundation, unchanged |
| Codeforces catalog, profile and submission import with the shared request gate | Data source for the recommender, contests, blitz and mentor views |
| Daily planner, timer, day adjustments | Stays; the planner's scoring is replaced by the skill model in C2 |
| Debrief, LLM pipeline, sandbox runner | Frozen (D8); the sandbox remains available for a future own-judge |

## Phases

Build one phase at a time. Each phase gets an eng review before code, and lands with regression tests and a PHASE_STATUS handoff.

### C1. Clubs, roles and privacy
- **Tables:** `clubs`, `club_memberships` (role: owner, mentor or student), and invite codes.
- **Roles:** one account can be a student in one club and a mentor in another.
- **Privacy rule:** a mentor sees a student's data only while the student is a member of the mentor's club, and the student can see what is shared. Rating, submissions, sheets and contest results are shared; journal notes stay private.
- **Two-way interaction:** mentors assign problems or sheets with a due date, and students reply or ask for help on an assignment (one comment thread per assignment).
- **Done when:** membership, role checks and the privacy rule are covered by API tests, including a removed member losing access.

### C2. Skill model and daily recommendations (the core)
- **Data:**
  - store Codeforces tags in the catalog;
  - widen the rating range to 800–3500 for beginners;
  - per student, derive solved, attempted and failed per problem from the imported submissions.
- **Model:** P(solve) = σ(θ_student,tag − b_problem):
  - b_problem starts from the Codeforces rating;
  - θ is updated Elo-style from each attempt;
  - a problem with several tags combines its tag skills.
  - Global priors are fitted offline on public submission data, so new students start sensibly.
- **Recommender:** each day, pick problems with P(solve) in a stretch band (around 0.4–0.7), weighted toward weak tags and toward the student's target rating. It never repeats a solved problem, and the time budget comes from the existing planner. Every pick carries a reason a mentor can read, for example "DP skill 1380 vs problem 1500: 52%".
- **Evaluation:** on held-out later submissions, the model must beat today's rule-based planner on log loss / AUC for predicting solves. The report is committed with the code.
- **Done when:** the model and evaluation script are tested, the planner uses it behind a flag, and the evaluation report shows it beats the baseline.

### C3. Problem sheets from Excel
- **Upload:** an `.xlsx` or `.csv` of problem links becomes a sheet (port of the demo). Codeforces links are matched to the catalog; other links are kept and checked off by hand.
- **Progress:** solved status comes from Codeforces submissions, plus a consistency view (streak, problems per week, calendar heatmap).
- **Sharing:** a mentor can share a sheet with the club.
- **Done when:** upload, matching, progress and consistency stats are tested with fixture spreadsheets, including malformed rows.

### C4. Club contests and blitz (D6)
- **Contests:** a mentor builds a contest from Codeforces problems with a start time and duration. Standings come from each participant's submissions made inside the window, read through the existing request gate. The scoring is ICPC-style (solved count, then penalty).
- **Blitz:** a 1v1 or small-group match on matched-difficulty problems with a short timer; the first accepted submission wins the round.
- **Rate limit:** the Codeforces API allows about one request every 2 s, so polling is batched per contest, and standings refresh about once a minute.
- **UI:** a VJudge-like contest page (problem list, timer, standings). The VJudge reference folder is empty (an unfetched submodule), so its repo URL is needed. Its UI is re-implemented, not copied, unless its license allows reuse.
- **Done when:** contest lifecycle and standings are tested against recorded API fixtures, including late, wrong-answer and outside-window submissions.

### C5. Mentor dashboard
- **Club overview:** rating trend, activity, consistency and inactive-student alerts.
- **Per-student view:** weak and strong tags from the skill model, recent contests, sheet progress and assignment status.
- **Done when:** every number on the dashboard traces to a tested query, and the privacy rule from C1 holds.

### C6. AI resource recommendations for mentors
- **Catalog:** a curated, versioned list of books, camps and online courses, each tagged by topic and level. Upcoming contests come from the Codeforces `contest.list` API.
- **Recommendation:** the first version is rule-based, matching weak tags and level to catalog entries. An LLM layer then ranks and explains picks for a student or the club. It uses only the curated catalog and the student's stats, behind the existing spend gates.
- **Done when:** recommendations cite only catalog entries (no invented books or camps), and the LLM step is optional and gated.

## Rule changes this pivot needs (AGENTS.md)
- **Club features are in scope:** mentors, clubs, Excel sheets, contests and blitz are no longer excluded.
- **Rating range:** 800–3500, not 1200–2000.
- **Codeforces tags:** they may be stored and used by the recommender and the mentor views, but are still never an input to LLM problem analysis.

## Open items
- The VJudge reference repo URL.
- **Security, urgent:** commit `159874d` in the public `p1ll3chan/my-code-sheet` history contains a real Neon `DATABASE_URL`. Rotate that database password.

---

# C1 eng review (/plan-eng-review, 2026-12-12)

Target: Phase C1 of this file (clubs, roles, invite codes, mentor privacy rule, mentor assignments with comment threads), branch `restructure/cf-reasoning-trainer`.

## Scope record
feature answers: none asked (no cuts recommended; every C1 feature was requested by the user); structure: B Smaller arrangement (D9, user answer 2026-12-12); accepted scope: C1 as written above, built as one `server/clubs/` module — `service.ts` (clubs, memberships, invites, assignments, comments), `access.ts` (the only membership/role check; every mentor read of student data calls it), one controller — plus migration 0012, `shared/clubs.ts`, client pages and tests; pending remedies: R1, R2, R3.

Scope Challenge result: scope accepted as-is.

Correction (no behavior change): the mentor-assigned work is stored as `club_assignments`, not `assignments`, because `training_assignments` already names the daily planner's rows (server/db/schema.ts).

Research [Layer 1]: authorize in the application layer through one guard; Postgres RLS is not added in C1 (table owners bypass it unless FORCE is set, and the local `cf_local` role owns every table). Sources: AWS RLS guidance, Permit.io and Neon RLS guides.

## Decision ledger

### R1: which role an invite code grants
Finding: 1, CRITICAL, confidence 8/10, docs/CLUB_PLATFORM_PLAN.md C1 ("`clubs`, `club_memberships` (role: owner, mentor or student), and invite codes"), reviewer: plan-eng-review Scope Challenge
Plan baseline: invite codes exist; the role they grant is unspecified
Runtime evidence: no club code exists yet (grep empty); registration already refuses a client-sent role (tests/security.test.ts:109)
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R1 invite role | unspecified, pending | codes grant student only; mentors are promoted by an owner from the roster | separate student and mentor codes |
| R2 last owner | pending | pending | pending |
| R3 regression contract | pending | pending | pending |
Question D10: which role may an invite code grant? Recommendation A (student-only codes; owner promotes mentors). Header: Invite role.
Options:
A) Student-only codes (recommended)
Codes only make students; an owner promotes a member to mentor from the roster. A leaked link can never expose student data. Effort same either way (human ~2h / CC ~10min).
B) Student and mentor codes
Owner can make a mentor code for co-mentors. Faster onboarding of mentors, but a leaked mentor link reveals every student's data until revoked.

State: approved
Actual answer: A) Student-only codes (D10, user answer 2026-12-12)
Accepted scope: invite codes only ever grant the student role; an owner promotes a member to mentor (or demotes) from the roster; tests prove a code cannot yield mentor or owner.
History: none

### R2: what happens when a club's last owner leaves
Finding: 2, CRITICAL, confidence 7/10, docs/CLUB_PLATFORM_PLAN.md C1 (roles owner/mentor/student; no rule for the last owner), reviewer: plan-eng-review Scope Challenge
Plan baseline: unspecified
Runtime evidence: no club code exists yet
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R1 invite role | approved: student-only codes (D10) | unchanged | unchanged |
| R2 last owner | unspecified, pending | the last owner cannot leave or be demoted until another member is made owner; deleting the club is the other way out | allowed; the club becomes read-only with no owner |
| R3 regression contract | pending | pending | pending |
Question D11: may a club's last owner leave? Recommendation A. Header: Last owner.
Options:
A) Require an owner (recommended)
The last owner cannot leave or be demoted until they make another member owner, or delete the club. Every club always has someone who can manage it. Human ~2h / CC ~10min.
B) Allow ownerless clubs
The owner can always leave; the club stays but nobody can invite, promote or delete. Simpler, but orphaned clubs pile up with students' data still visible to remaining mentors.

State: approved
Actual answer: A) Require an owner (D11, user answer 2026-12-12)
Accepted scope: the last owner cannot leave or be demoted until another member is made owner; deleting the club is allowed; the check runs inside the same transaction as the membership change, with tests for leave, demote and concurrent demotion of two owners.
History: none

### R3: regression contract for existing owner-only routes
Finding: 3, CRITICAL, confidence 8/10, server/routes/index.ts:36-43 (notes, training, codeforces routes all scoped to req.user.id, e.g. server/services/notes.service.ts:8), reviewer: plan-eng-review Test review (IRON RULE)
Plan baseline: C1 says a mentor sees a student's data while they share a club; it does not say which routes serve that data
Runtime evidence: every existing private route filters by the caller's own id; tests/security.test.ts:64 proves two accounts cannot touch each other's notes
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R1 invite role | approved (D10) | unchanged | unchanged |
| R2 last owner | approved (D11) | unchanged | unchanged |
| R3 regression contract | pending | existing routes stay owner-only; mentors read student data only through new /api/clubs routes that call access.ts; a test proves a mentor gets 404 on the student's /api/notes, /api/training and debrief routes; all 127 existing tests pass unchanged | same, plus the full suite rerun with every account in a club |
Question D12: how to protect existing behavior? Recommendation A. Header: Regression.
Options:
A) Route isolation test (recommended)
Existing routes stay owner-only and unchanged; mentor reads go only through new /api/clubs routes via access.ts; new tests prove a mentor in the same club still gets 404 on the student's notes, training and debrief routes; the 127 existing tests pass unchanged. Human ~3h / CC ~15min.
B) Isolation test plus club-wide rerun
Everything in A, and the existing integration tests also run with each test account placed in a shared club, to catch any query that starts joining on membership. Human ~1 day / CC ~40min; slower suite.

State: approved
Actual answer: A) Route isolation test (D12, user answer 2026-12-12)
Accepted scope: existing notes, training, debrief and Codeforces routes stay owner-only and unchanged; mentors read student data only through new /api/clubs routes that call access.ts; new tests prove a same-club mentor gets 404 on the student's /api/notes, /api/training and debrief routes; all 127 existing tests pass unchanged.
History: none

### R4: invite code lifecycle and guessing
Finding: 4, CRITICAL, confidence 7/10, docs/CLUB_PLATFORM_PLAN.md C1 ("invite codes"), reviewer: plan-eng-review Architecture (realistic failure: codes guessed or reused forever); existing limiter: server/routes/index.ts:32-33 (authLimiter on register/login)
Plan baseline: invite codes with no format, lifetime or rate limit
Runtime evidence: an authLimiter exists for auth routes; no join route exists yet
Comparison grid:
| Choice | Current | A | B |
|---|---|---|---|
| R1 invite role | approved (D10) | unchanged | unchanged |
| R2 last owner | approved (D11) | unchanged | unchanged |
| R3 regression | approved (D12) | unchanged | unchanged |
| R4 code lifecycle | unspecified, pending | 12-char random codes, stored hashed, revocable by owner, optional expiry; join rate-limited like login | one permanent code per club, no limit |
Question D13: invite code lifecycle? Recommendation A. Header: Invite codes.
Options:
A) Random, revocable, rate-limited (recommended)
12-character random codes stored hashed; owner can revoke and set an optional expiry; the join route is rate-limited like login. Human ~3h / CC ~15min.
B) One permanent code per club
Simplest; the code never changes and joins are unlimited, so a leaked or guessed code keeps admitting students until the club is deleted.

State: approved
Actual answer: A) Random, revocable, rate-limited (D13, user answer 2026-12-12)
Accepted scope: 12-character random invite codes stored as sha256 hashes; owner can list, create, revoke and set an optional expiry; the join route is rate-limited like login; tests cover revoked, expired, unknown and rate-limited joins.
History: none

## 1. Architecture review

**Data model (C1):**
- `clubs`: id, name, created_at.
- `club_memberships`: club_id, user_id, role (owner, mentor or student), joined_at; unique (club_id, user_id).
- `club_invites`: id, club_id, code_hash (unique), created_by, expires_at (nullable), revoked_at (nullable).
- `club_assignments`: id, club_id, mentor_id, student_id, problem_key → cf_problems, note, due_on, status.
- `club_assignment_comments`: id, assignment_id, author_id, body, created_at.

Roles live only on memberships, never on `users` (registration keeps refusing a role field, tests/security.test.ts:109).

```
request ─► requireAuth ─► clubs.controller ─► access.require(clubId, userId, need)
                                                   │ 404 if not a member (no existence leak)
                                                   │ 403 if the role is too low
                                                   ▼
                                          membership {clubId, userId, role}
                                                   ▼
                                     clubs/service.ts (takes the membership, not raw ids)
```

**Design twice:**
- **Shape A (chosen):** a module with one guard. `access.require()` returns a membership object, and every service function that reads another member's data takes that object as an argument, so calling the service without the guard doesn't compile.
- **Shape B:** an Express middleware that attaches `req.clubRole` per route. It's shallower: every route must remember to mount it, and services trust whatever the request carries.

A hides the policy behind one call and makes the guard impossible to skip from the services' side, so A is the pick.

**Red flags checked:**
- *Split ownership:* avoided, because role checks live only in `access.ts`.
- *Two ways to do one task:* mentor reads never reuse the owner-only training or notes services (R3).
- *Importable internals:* `service.ts` exports only functions that take a membership.
- *Hand-synced list:* the role values come from one zod enum in `shared/clubs.ts`, which also feeds the SQL check constraint.
- *Shallow module, pass-through, temporal decomposition, information leakage:* none found.

**Realistic production failures:**
- Invite codes guessed or leaked (R4).
- The last owner leaving (R2).
- A mentor reaching private data (R3).
- Two owners demoting each other at the same moment. This is covered by R2's in-transaction check, which locks the club's owner rows.

**Distribution:** no new artifact.

Findings: 4 (R1–R4), all CRITICAL, all approved (D10–D13).

## 2. Code quality review
- **Reuse:** `asyncHandler`, `HttpError`, `requireAuth`, the zod `.strict()` input pattern (shared/training.ts:21), the `beforeId`/limit history pagination pattern, and the existing rate limiter.
- **No new dependency.** Invite codes use `node:crypto` (`randomBytes`) and sha256 hashing, which the repo already uses.

No issues found.

## 3. Test review

Framework: Node's test runner with real disposable PostgreSQL (`npm test`, tests/helpers.ts).

```
CODE PATHS                                         USER FLOWS
[+] server/clubs/access.ts                         [+] Create a club, invite students
  ├── [GAP] member with enough role → ok             ├── [GAP] owner creates club, gets a code
  ├── [GAP] not a member → 404                       ├── [GAP] student joins with the code
  └── [GAP] role too low → 403                       └── [GAP] owner promotes a student to mentor
[+] server/clubs/service.ts                        [+] Mentor assigns, student replies
  ├── [GAP] join: valid / revoked / expired / unknown├── [GAP] mentor assigns a problem with a due date
  ├── [GAP] join twice → no duplicate membership     ├── [GAP] student comments; mentor replies
  ├── [GAP] promote/demote; last owner blocked (R2)  └── [GAP] removed student: mentor loses access
  ├── [GAP] concurrent demotion of two owners (R2) [+] Error states
  ├── [GAP] assignment to a non-member student → 4xx ├── [GAP] bad or revoked code message
  └── [GAP] comment by a non-member → 404            └── [GAP] rate-limited join message
[+] Regression (R3)
  ├── [GAP] same-club mentor → 404 on student's /api/notes, /api/training, debrief
  └── [★★★ TESTED] 127 existing tests must pass unchanged

COVERAGE: 1/19 paths (all new code is untested until built) | QUALITY: ★★★:1 | GAPS: 18 (0 E2E, 0 eval)
```

**Required tests** (all derived from approved items):
- `tests/clubs.test.ts`:
  - access guard: 404 for non-members, 403 for a role that's too low;
  - invite lifecycle (R4): unknown, revoked, expired and rate-limited joins;
  - a code never grants mentor or owner (R1);
  - last-owner rule, including concurrent demotion (R2);
  - assignment and comment threads limited to members;
  - a removed member loses access.
- `tests/clubs.test.ts`, regression (R3): a same-club mentor gets 404 on the student's notes, training and debrief routes.
- `tests/security.test.ts`: migration count pin goes 12 → 13.
- `tests/ui.test.ts`: navigation includes Clubs.

Tests made obsolete: none.

Findings: 0 beyond R3 (every gap above is required proof for an approved item).

## 4. Performance review
- **Lists:** roster, assignments and comments use indexed, bounded lists: (club_id, user_id) unique, (club_id, student_id, due_on), (assignment_id, created_at). The comment-thread scale is unknown, so threads use the existing limit 100 and `beforeId` cursor.
- **Access checks:** one primary-key lookup per request.

No issues found.

## Outside voice (native fallback, 2026-12-12)
Codex unavailable (configured model `gpt-6.2-astra` not available on the account). An independent Plan-agent review completed within the 5-minute limit: VERDICT FINDINGS, 12 findings. Recommendation: revise C1 before writing code.

Handled without a new question (corrections or necessary work for approved items):
- O2: "the student can see what is shared" is already a C1 requirement; it is required work (a "who can see my data" view and API) with a test.
- O5: the membership is a branded type constructed only in `access.ts`; this is what makes D9's guard hold.
- O9: D11's check locks the `clubs` row (`SELECT ... FOR UPDATE`) and re-counts owners after the lock; the race test uses two real pool connections.
- O11: per D13 a code is shown once at creation; listing shows metadata only.
- O10: unchanged from D13 (rate-limited like login).
- O12: the client UI gets /plan-design-review before build.

### O1: mentor read routes for shared student data
Finding: outside voice 1, Critical — C1 promises mentors see rating and submissions but names no route, so "Done when" cannot be tested.
Grid: | O1 | Current: pending | A: C1 adds GET /api/clubs/:id/students/:userId/summary (rating, rating history, recent submissions) via access.ts, tested for member, non-member and removed | B: keep plan text unchanged | C: investigate | D: defer: move this part of "Done when" to C5 |
State: approved
Actual answer: A) Apply: add summary route (D14, user answer 2026-12-12)
Accepted scope: GET /api/clubs/:id/students/:userId/summary returns the student's rating, rating history and recent submissions through access.ts; tests cover a member mentor (200), a non-member (404) and a removed student (404).

### O3: roster and thread field projection
Finding: outside voice 3, High — users has email (server/db/schema.ts:8-15); nothing limits what club responses return.
Grid: | O3 | Current: unspecified | A: club responses return only user id, username and name; a test asserts no email appears in any /api/clubs response | B: keep unspecified | C: investigate | D: defer |
State: approved
Actual answer: A) Apply: name only (D15, user answer 2026-12-12)
Accepted scope: every /api/clubs response exposes only user id, username and display name for other members; a test asserts no email appears in any club response.

### O4: role permission matrix
Finding: outside voice 4, High — role powers undefined, so access.ts has no policy.
Grid: | O4 | Current: undefined | A: owner ⊇ mentor powers; one role per club; owner: codes, promote/demote, remove anyone, delete club; mentor: see students, assign, comment, remove students only; student: own data, comment on own assignments, leave; mentors see students' data only, not other mentors' | B: keep undefined | C: investigate | D: defer |
State: approved
Actual answer: A) Apply matrix (D16, user answer 2026-12-12)
Accepted scope: one role per club; owner has every mentor power plus invite codes, promote/demote, remove anyone, delete club; mentor sees students' data, assigns, comments, removes students only; student sees own data and assignments, comments on own assignments, leaves; mentors never see other mentors' or owners' data; access.ts enforces this table and each row has a test.

### O6: assignment scope and status
Finding: outside voice 6, Medium — sheets need C3; status undefined; unknown problem keys.
Grid: | O6 | Current: "assign problems or sheets" | A: C1 assigns Codeforces problems only (sheets in C3 via a later nullable sheet_id); status todo/done set by the student, auto-done when an accepted CF submission is imported; unknown key → 400 | B: keep as written | C: investigate | D: defer |
State: approved
Actual answer: A) Apply: problems, auto-done (D17, user answer 2026-12-12)
Accepted scope: C1 assigns Codeforces problems only (sheet assignments in C3 via a later nullable sheet_id); status todo/done, set by the student and set to done automatically when an accepted submission for that problem is imported; an unknown problem key returns 400; tests seed cf_problems.

### O7: data on removal, rejoin and club deletion
Finding: outside voice 7, Medium — no lifecycle rule.
Grid: | O7 | Current: unspecified | A: removal or leaving deletes the membership only; assignments and comments stay but are visible only to current members; rejoin restores them; deleting a club cascades all club rows; the student's own Codeforces and training data is never touched | B: keep unspecified | C: investigate | D: defer |
State: approved
Actual answer: A) Apply: hide, restore (D18, user answer 2026-12-12)
Accepted scope: leaving or removal deletes only the membership; assignments and comments stay but are visible only through a current membership, so they reappear on rejoin; deleting a club cascades all club rows; no club action touches a user's Codeforces or training data; tests cover remove, rejoin and club deletion.

### O8: creation limits
Finding: outside voice 8, Medium — unlimited clubs, members and codes.
Grid: | O8 | Current: unlimited | A: at most 5 clubs owned per user, 200 members and 10 active codes per club, club creation rate-limited | B: keep unlimited | C: investigate | D: defer |
State: approved
Actual answer: A) Apply limits (D19, user answer 2026-12-12)
Accepted scope: at most 5 clubs owned per account, 200 members and 10 active invite codes per club [estimated, adjustable constants], club creation rate-limited; each limit returns a clear error and is tested at its boundary.

Approval readiness: PASS — R1 (D10), R2 (D11), R3 (D12), R4 (D13), O1 (D14), O3 (D15), O4 (D16), O6 (D17), O7 (D18), O8 (D19) each cite their own user answer; scope record cites D9.

## NOT in scope (C1)
- Sheet assignments (C3, via a later nullable `sheet_id`), contests and blitz (C4), the full mentor dashboard (C5), AI resources (C6).
- Postgres row-level security: application-layer guard only (research note above).
- Emailing or messaging members outside the app (D15 keeps emails out of club responses).

## What already exists (reused, not rebuilt)
- Auth, CSRF and sessions: `requireAuth` (server/middlewares/security.ts) and the login rate limiter.
- Error and input handling: `asyncHandler` and `HttpError` (server/http.ts), zod `.strict()` inputs (shared/training.ts).
- Codeforces data for the D14 summary route: `user_cf_profiles`, rating changes and `user_cf_submissions`. These are read-only here.
- Auto-done (D17) hooks into the existing submission import (server/codeforces/profile.ts).

## Failure modes
| Path | Realistic failure | Covered by |
|---|---|---|
| Join with a code | leaked or guessed code | D10, D13 tests (revoked, expired, unknown, rate limit) |
| Owner changes | two owners demote each other at once | D11 + O9 club-row lock; race test on two connections |
| Mentor reads | mentor reaches a student's private notes or training | D12 isolation test (404) |
| Summary route | removed student still visible | D14 test (404 after removal), D18 |
| Rosters and threads | email harvested by a joiner | D15 test (no email in any club response) |
| Auto-done | import fails, so status stays todo | visible as todo, with the manual tick (D17); never silent data loss |
| Creation | flood of clubs or codes | D19 limits, tested |

Critical gaps: 0.

## Worktree parallelization strategy
Sequential implementation, no parallelization opportunity: schema, the access guard, service, routes and client all depend on the C1 tables in order.

## Implementation Tasks
- [ ] **T1 (P1, human: ~1 day / CC: ~30min)** — schema — migration 0012: `clubs`, `club_memberships`, `club_invites`, `club_assignments`, `club_assignment_comments` with indexes, FKs and D18 cascades
  - Surfaced by: Architecture data model; D18
  - Files: server/db/schema.ts, migrations/0012_*.sql (generated), tests/security.test.ts (pin 12→13)
  - Verify: npm run check; npm test
- [ ] **T2 (P1, human: ~1 day / CC: ~30min)** — server/clubs/access.ts — the branded membership guard and the D16 role matrix
  - Surfaced by: D9, D16, O5
  - Files: server/clubs/access.ts, shared/clubs.ts
  - Verify: tests/clubs.test.ts matrix rows (404 non-member, 403 role too low)
- [ ] **T3 (P1, human: ~2 days / CC: ~1h)** — server/clubs/service.ts + controller — clubs, invites (D10, D13), roles and last-owner rule (D11, O9), assignments with auto-done (D17), comments, summary route (D14), field projection (D15), limits (D19), leave/remove/rejoin (D18)
  - Files: server/clubs/service.ts, server/controllers/clubs.controller.ts, server/routes/index.ts, server/codeforces/profile.ts (auto-done hook)
  - Verify: tests/clubs.test.ts
- [ ] **T4 (P1, human: ~3h / CC: ~15min)** — tests — the regression isolation test (D12) and the no-email test (D15)
  - Files: tests/clubs.test.ts
  - Verify: npm test (all 127 existing tests unchanged)
- [ ] **T5 (P2, human: ~2 days / CC: ~1h)** — client — clubs list, club page (roster, codes, assignments, threads) and the student "who can see my data" view (O2), after /plan-design-review
  - Files: client/src/pages/clubs*.tsx, client/src/lib/clubs.ts, client/src/lib/navigation.ts, client/src/App.tsx, tests/ui.test.ts
  - Verify: tests/ui.test.ts; a browser check

## Completion summary
- Step 0: Scope Challenge — scope accepted as-is (structure B, D9)
- Reality rows: 8/8 applicable rows emitted, 0 unverified premises
- Architecture Review: 4 issues found (R1–R4)
- Code Quality Review: 0 issues found
- Test Review: diagram produced, 18 gaps identified (all required proof of approved items)
- Performance Review: 0 issues found
- NOT in scope: written
- What already exists: written
- TODOS.md updates: 0 items proposed to user
- Failure modes: 0 critical gaps flagged
- Unresolved decisions: 0 in this review
- Outside voice: codex unavailable (model not available on account); native Plan-agent fallback completed, 12 findings (6 decided D14–D19, 6 handled as corrections)
- Parallelization: 1 lane, 0 parallel / 5 sequential
- Lake Score: 1/10 (10 answers scored; only D15 picked a 10/10 option; D12 picked A=9 over B=10, the others had no 10/10 option)

## Reality rows
REALITY: premise-table pass unverified=0 users has no role, registration rejects a role field, ownership filters by user id cf-reasoning-trainer/server/db/schema.ts:8
REALITY: already-done pass no club or mentor code in server, shared or client; nothing new on main since 2026-12-11 cf-reasoning-trainer/server/routes/index.ts:31
REALITY: surface-check pass C1 named no CLI or route before review; existing routes verified cf-reasoning-trainer/server/routes/index.ts:31
REALITY: binding-decisions pass D5-D8 respected (C1 grows the trainer per D5) cf-reasoning-trainer/docs/CLUB_PLATFORM_PLAN.md:19
REALITY: numbers pass D19 limits are tagged [estimated]; no other numbers in C1 cf-reasoning-trainer/docs/CLUB_PLATFORM_PLAN.md:1
REALITY: deferred-asks pass no linked issue; the user's two-way interaction ask is covered by assignment threads cf-reasoning-trainer/docs/CLUB_PLATFORM_PLAN.md:44
REALITY: pr-count pass one PR (no .gstack/ship-policy.json) cf-reasoning-trainer/AGENTS.md:1

# C1 design review (/plan-design-review, 2026-12-12)

Target: C1 client pages (clubs list, club page, student "who can see my data" view). No DESIGN.md (the prior review's /design-consultation TODO is still open). Mockups: 0 of 3 generated (no image API key). Outside voices: Claude subagent completed [single-model]; Codex unavailable.

## Design decisions
- **D20 Role-first club page (Pass 1):**
  - **Student** lands on *My assignments* (to-do first, then by due date).
  - **Mentor** lands on a *Students* table with name, rating, open assignments and overdue count, sorted by most overdue. A row opens that student's D14 summary.
  - **Owner** gets the mentor view plus *Members* and *Invite codes* tabs (shadcn Tabs). Students never see management controls.
- **D21 Truthful sidebar (Pass 1):** layout.tsx shows "Private account" only when the user is in no club; otherwise "Shared with N mentors", linking to the who-can-see view. Add "Clubs" to lib/navigation.ts, and change the subtitle "Personal practice space" to "Practice and club training".

```
Clubs (nav)
 ├─ /clubs ............ my clubs (one row each: name, my role, members) + "Join with a code" + "Create a club"
 └─ /clubs/:id
     ├─ student: My assignments ▸ (row expands thread) │ Who can see my data
     ├─ mentor:  Students (sorted by overdue) ▸ summary │ Assignments
     └─ owner:   Students │ Assignments │ Members │ Invite codes
```
Pass 1 Information Architecture: 2/10 → 8/10 (remaining: mobile ordering, Pass 6).

- **D22 Interaction states (Pass 2):**

| Feature | Loading | Empty | Error | Success | Partial |
|---|---|---|---|---|---|
| Clubs list | row skeletons | "You're not in a club yet." Primary "Join with a code", secondary "Create a club" | "Couldn't load your clubs. Try again" | rows: club name, my role, member count | — |
| Join with a code | button spinner | — | revoked or expired: "This code no longer works. Ask your club owner for a new one."; unknown: "We don't recognise that code. Check it and try again."; rate-limited: "Too many tries. Wait N minutes." | consent step (D23), then the club page | — |
| Mentor Students table | table skeleton | owner: "No students yet. Share an invite code" (links to Invite codes); mentor: "No students yet." | "Couldn't load students. Try again" | sorted by overdue | rows with no handle show "No Codeforces handle" |
| Student summary (D14) | section skeletons | "No Codeforces handle connected yet." (never a 0 rating) | 404 (removed or not a member): "This student is no longer in the club." | rating, history chart, recent submissions | import running: "Importing history…" |
| Assignments | list skeleton | student: "No assignments yet."; mentor: "No assignments yet. Assign a problem" | "Couldn't load assignments" | rows with status; "Last synced N min ago" | — |
| Comment thread | thread skeleton | "No comments yet." | send failed: the draft is kept, with "Couldn't send. Try again" | the comment appears at the bottom | — |
| Limits (D19) | — | — | the button is disabled, with the reason inline ("Club is full: 200 members", "10 active codes: revoke one first") | — | — |

Pass 2 Interaction States: 1/10 → 9/10 (remaining: exact skeleton shapes left to implementation).

- **D23 Join consent (Pass 3):** after a valid code, one confirm step: "Joining {club} shares your Codeforces rating, rating history and recent submissions with its {N} mentors. Your journal notes and training timer stay private." with **Join club** and **Cancel** buttons. Server consequence: `POST /api/clubs/join/preview` returns the club name and mentor count for a code without joining. It uses the D13 rate limit and the same error wording as joining (D22).

Journey storyboard:

| Step | User does | User feels | Plan specifies |
|---|---|---|---|
| 1 | Student opens Clubs for the first time | unsure, new | empty state with "Join with a code" primary (D22) |
| 2 | Types the code from the mentor | nervous about mistakes | specific error wording, never a bare "invalid" (D22) |
| 3 | Sees what will be shared | cautious | consent step with shared and private lists, and Cancel (D23) |
| 4 | Joins and lands on My assignments | oriented | role-first page (D20); sidebar now says "Shared with N mentors" (D21) |
| 5 | Mentor opens the club the next day | wants to know who is stuck | Students table sorted by overdue (D20) |
| 6 | Student solves on Codeforces | proud, wants credit | auto-done with "Last synced N min ago" (D17, D22) |

Time horizons: 5 seconds, the student knows where to type the code. 5 minutes, they know what's shared and what to do next. 5 years, the label never lies about privacy (D21).

Pass 3 User Journey: 2/10 → 8/10 (remaining: leaving a club (Pass 7)).

- **Pass 4 (AI Slop):** the surface is OPERATE (app UI). This reuses the prior review's approved rule, "cards only when the card is the interaction": students, members, codes, assignments and threads are table or list rows; only a clubs-list entry (the whole row navigates) may be a card. Section headings state what the area is ("Students", "Invite codes"). No hero, gradients, icon grids or mood copy. Pass 4 AI Slop: 5/10 → 8/10 (remaining: typography and color wait on DESIGN.md).
- **D24 Components (Pass 5):** add the shadcn primitives table, badge, dropdown-menu, alert-dialog and select to client/src/components/ui, styled like the existing kit.
- **D25 Dependencies (Pass 5):** add @radix-ui/react-dropdown-menu, @radix-ui/react-alert-dialog and @radix-ui/react-select. They're the same family as the Radix packages already installed. Justification: tested focus trapping and keyboard menus.

Pass 5 Design System: 3/10 → 6/10 (remaining: no DESIGN.md, tracked in TODOS.md "UI: align ... with DESIGN.md").

- **D26 Mobile (Pass 6):** under 768px, each table row becomes a two-line list item. Line 1 has the name and status; line 2 has rating and due date, muted. The key number stays visible (mentor: overdue count; student: due date). Tabs become a horizontally scrollable strip, row actions are 44px tap targets at the row end, threads open full width below their row, and the sidebar uses the app's existing mobile menu.
- **D27 Accessibility (Pass 6):**
  - Every action is reachable by keyboard in visual order, with a visible focus ring.
  - Tables use real table markup with column headers.
  - Role and status badges carry text, never color alone.
  - The invite-code Copy button is labelled and announces "Copied".
  - Joined, comment-sent and code-revoked are announced through a polite live region (the existing toast).
  - Errors are linked to their input with aria-describedby.
  - Body text is at least 16px at 4.5:1 contrast; touch targets are 44px.

Pass 6 Responsive & Accessibility: 1/10 → 8/10 (remaining: real-device check after build, via /design-review).

- **D28 Invite code reveal (Pass 7):** a new code appears inline at the top of *Invite codes* in a highlighted row. It shows the code in large monospace, with **Copy** and **Copy invite message** buttons and the note "You won't see this code again. Copy it now." It stays until the owner clicks **Done**. Listed codes show created date, creator, expiry, a "Revoked" badge and "N of 10 active".
- **D29 Graded confirms (Pass 7):**
  - Remove, demote and revoke use a dialog that states the consequence (e.g. "Remove {name}? Their assignments and comments stay, hidden until they rejoin.").
  - Leave states what stops being shared.
  - For the last owner, Leave is disabled with the tooltip "Make another member owner first, or delete the club" (D11).
  - Delete club requires typing the club name, and says that club assignments and comments are deleted but personal Codeforces and training data is not.
- **D30 Assignment form (Pass 7):**
  - The Problem field accepts a code (1850C) or a Codeforces link, and shows the name and rating once recognised, before saving.
  - The "For" field takes one student, or All students (one assignment per current student).
  - Due date and note are optional. The button reads "Assign to N students".
  - Server consequences: a catalog lookup `GET /api/clubs/:id/problems/:key` (members only), and batch creation for All students (one transaction, D19 limits respected).
- **D31 Who can see my data (Pass 7):**
  - "Shared with your club mentors": rating, rating history, recent submissions, your assignments and comments.
  - "Never shared": journal notes, training timer and daily plan.
  - Then each club: name, your role, mentor and owner names (D15), and Leave (D29).
  - Empty: "Nothing is shared. You're not in any club."
- **D32 Threads (Pass 7):**
  - Clicking an assignment row expands its thread below the row, oldest first, with author and time, and a reply box at the bottom. One thread is open at a time.
  - A "new" marker shows on rows with unseen comments. Server consequence: a per-user, per-assignment `last_seen_at`.
  - The reply draft is seeded once per assignment and survives refetches (prior learning `query-refetch-wipes-form-state`).

| Decision needed | If deferred |
|---|---|
| all resolved (D28–D32) | — |

## Design: NOT in scope
- DESIGN.md (typography, color tokens, browser surfaces): tracked in the existing TODOS.md item "UI: align Settings, Progress and Auth with DESIGN.md" (needs /design-consultation).
- Visual mockups: none could be generated (no image API key); run /design-shotgun after one is set.
- Notifications outside the app for new comments.

## Design: what already exists
- The app shell and sidebar (client/src/components/layout.tsx), navigation (client/src/lib/navigation.ts), and the shadcn kit (button, form, input, label, tabs, textarea, toast, tooltip, skeleton, card) plus the Radix packages it already uses.
- The prior design rule "cards only when the card is the interaction" (2026-11-28 design review).

## Design Implementation Tasks
- [ ] **DT1 (P1, human: ~2h / CC: ~10min)** — components — add shadcn table, badge, dropdown-menu, alert-dialog and select, plus the 3 Radix packages (D24, D25). Files: client/src/components/ui/*, package.json. Verify: npm run check.
- [ ] **DT2 (P1, human: ~2h / CC: ~10min)** — shell — the truthful sidebar label and Clubs navigation (D21). Files: client/src/components/layout.tsx, client/src/lib/navigation.ts, tests/ui.test.ts. Verify: a ui test for both labels.
- [ ] **DT3 (P1, human: ~2 days / CC: ~1h)** — clubs pages — the role-first club page (D20), states (D22), join with consent (D23), code reveal (D28), confirms (D29), assignment form (D30), share view (D31), inline threads (D32). Files: client/src/pages/clubs*.tsx, client/src/lib/clubs.ts. Verify: tests/ui.test.ts plus a browser check.
- [ ] **DT4 (P1, human: ~4h / CC: ~20min)** — server additions from design: join preview (D23), problem lookup and batch assign (D30), comment last_seen_at (D32). Files: server/clubs/service.ts, server/controllers/clubs.controller.ts, migration 0012. Verify: tests/clubs.test.ts.
- [ ] **DT5 (P2, human: ~4h / CC: ~20min)** — mobile and accessibility — two-line rows under 768px (D26) and the a11y spec (D27). Files: client/src/pages/clubs*.tsx. Verify: a 375px browser check and a keyboard-only walk-through.

## Design Review Completion Summary
```
  +====================================================================+
  |         DESIGN PLAN REVIEW — COMPLETION SUMMARY                    |
  +====================================================================+
  | System Audit         | no DESIGN.md; UI scope: 3 screens (C1)      |
  | Step 0               | 2/10, all 7 dimensions                      |
  | Pass 1  (Info Arch)  | 2/10 → 8/10 after fixes                    |
  | Pass 2  (States)     | 1/10 → 9/10 after fixes                    |
  | Pass 3  (Journey)    | 2/10 → 8/10 after fixes                    |
  | Pass 4  (AI Slop)    | 5/10 → 8/10 after fixes                    |
  | Pass 5  (Design Sys) | 3/10 → 6/10 after fixes                    |
  | Pass 6  (Responsive) | 1/10 → 8/10 after fixes                    |
  | Pass 7  (Decisions)  | 5 resolved, 0 deferred                     |
  +--------------------------------------------------------------------+
  | NOT in scope         | written (3 items)                           |
  | What already exists  | written                                     |
  | TODOS.md updates     | 0 items proposed (DESIGN.md TODO exists)    |
  | Approved Mockups     | 0 generated, 0 approved (no image API key)  |
  | Decisions made       | 13 added to plan (D20–D32)                  |
  | Decisions deferred   | 0                                           |
  | Overall design score | 1/10 → 6/10                                 |
  +====================================================================+
```
Pass 5 stays at 6/10 until DESIGN.md exists (the existing TODO, via /design-consultation); every other pass is 8 or higher.

Unresolved design decisions: none.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex via `/plan-eng-review` and `/plan-design-review` (native fallbacks) | Independent 2nd opinion | 6 | unavailable (Claude subagent fallbacks completed) | eng: 12 findings (6 decided D14–D19); design: 10 findings, folded into D20–D32 |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 2 | ISSUES OPEN (all mapped to approved work) | 4 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 2 | ISSUES OPEN (Pass 5 at 6/10 until DESIGN.md) | score: 1/10 → 6/10, 13 decisions |
| DX Review | `/plan-devex-review` | Developer experience gaps | 1 | earlier run covers the single-player trainer, not C1 | — |

- **OUTSIDE COVERAGE:** Codex was unavailable in both phases: the configured model `gpt-6.2-astra` isn't available on the ChatGPT account. A Claude subagent fallback completed in both (eng: Plan agent, 12 findings; design: general-purpose, 10 findings, `[single-model]`). A fallback doesn't count as outside coverage.
- **VERDICT:** no review is CLEAR. C1 has 0 unresolved decisions. Eng tasks T1–T5 and design tasks DT1–DT5 are approved and ready to implement. Design stays at 6/10 until DESIGN.md exists (an existing TODO, via /design-consultation).

NO UNRESOLVED DECISIONS
