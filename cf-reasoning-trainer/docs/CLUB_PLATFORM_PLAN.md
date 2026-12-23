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
- **Privacy decision first (from C2 R7):** daily-pick reasons and skill numbers are student-only today, and the sharing page says "Daily plan: never shared". Showing them to mentors needs a decision, new consent text and a sharing-page update.
- **Done when:** every number on the dashboard traces to a tested query, and the privacy rule from C1 holds.

### C6. AI resource recommendations for mentors
- **Catalog:** a curated, versioned list of books, camps and online courses, each tagged by topic and level. Upcoming contests come from the Codeforces `contest.list` API.
- **Recommendation:** the first version is rule-based, matching weak tags and level to catalog entries. An LLM layer then ranks and explains picks for a student or the club. It uses only the curated catalog and the student's stats, behind the existing spend gates.
- **Done when:** recommendations cite only catalog entries (no invented books or camps), and the LLM step is optional and gated.

### C7. Faculty and club-lead workspaces (user feedback, 2026-12-23)

**The feedback:** mentors had no way to open one student's progress, and faculty mentors and student club leads need their own sign-in and screens, with leads seeing less than mentors.

**Decisions (user, 2026-12-23):**

| # | Decision | Rejected |
|---|---|---|
| D59 | **Separate sign-in pages and account types.** `/auth` is for students and `/faculty/auth` for faculty. The account type is chosen at sign-up and fixed. A correct password on the wrong page is refused with a pointer to the right page; a wrong password never reveals the type. Only faculty accounts create clubs. | One login with role-based workspaces |
| D60 | **Staff roles need faculty accounts and a mentor code.** The type is self-declared, so it never grants access by itself. Owners issue separate mentor invite codes, and only faculty accounts can use them. Student codes are for student accounts only. Owner and mentor roles belong to faculty accounts; the student role to student accounts. | Faculty joining as mentor with any code |
| D61 | **Club lead is a flag on a student membership** (`club_memberships.is_lead`). Leads stay students everywhere: they practise, appear in the mentor's lists and have their own profile. Owners and mentors set or clear the flag. | A separate staff-like role |
| D62 | **Leads see activity, not details.** Per student: days practised and problems solved this week, sheet ticks and assignments done. No rating, handle, submissions, verdicts or coach requests. The sharing page and join consent say this. | Mentor view minus private data; club totals only |
| D63 | **Student profile page** (`/clubs/:clubId/students/:userId`) for owners and mentors, built only from already-shared data: rating and history, per-topic results (180 days), recent submissions, assignments, shared-sheet progress and resources. No skill model, daily plan or streak (R7 unchanged). | Adding the daily plan and skills (needs new consent) |
| D64 | **Faculty workspace:** its own menu (Clubs today, Manage clubs, Sheets, Settings), and the faculty home shows the club overview of every club they run. Student practice pages are not in the faculty menu. | |

### C8. Statement capture extension (user request, 2026-12-24)

**Why:** since 2026-12-23 Codeforces' Cloudflare challenges every non-browser request for a problem page, both from AWS and from a home connection, so the server can no longer load statements or their samples (`cf_statement_blocked`, 403, `cf-mitigated: challenge`). The Codeforces API still works. The interim fallback is shipped in the working tree: the workspace explains how to paste samples, and Run waits for one.

**What it is:** a small browser extension (Chrome, Edge and Brave, Manifest V3). It reads the statement of a Codeforces problem page **the student opened and passed themselves**, and hands it to the open CPTeam workspace. Codeforces sees an ordinary person reading one page.

**Hard limits (not negotiable in this phase):**
- No solving, relaying or skipping Cloudflare/Turnstile challenges; no headless browser, proxy or fingerprinting (AGENTS.md rule).
- One page per user action. The extension never opens, crawls or prefetches pages on its own.
- No submitting to Codeforces and no stored Codeforces sessions or cookies (no remote judge, no bot accounts). Submit stays a link.
- It reads only the statement elements on Codeforces problem pages. No cookies, no other sites, no history, no remote code, no analytics.
- No new npm dependencies. The extension is plain JavaScript in its own `extension/` folder, outside the app build.

**Flow:**
1. The workspace's failed-statement panel detects the extension (its app-page script sets `data-cpteam-extension="<version>"` on `<html>`). With it: **Get the statement with the extension**. Without it: a link to the install steps; the paste fallback stays.
2. That button opens the Codeforces problem page in a new tab: a normal link, clicked by the student. The URL carries `#cpteam` so the extension knows the request came from the workspace.
3. On the Codeforces tab, the content script waits until `.problem-statement` exists. If Cloudflare shows a challenge, the student completes it like any visitor; the script doesn't touch it.
4. It takes the `.problemindexholder` / `.problem-statement` HTML (capped at 512 KB) and the page URL. For a `#cpteam` tab it sends at once (see D66); otherwise it shows a **Send to myicpcteam** button.
5. The background worker passes it to the content script on the open CPTeam tab, which posts it to the page (`window.postMessage`, `source === window` and a type check). Nothing is kept if no CPTeam tab is open; the student gets a short "open the problem in CPTeam first" note.
6. The workspace uploads it with its normal session and CSRF token: `POST /api/problems/:contestId/:index/capture`. The server treats the HTML as untrusted and re-parses it.

This relay needs no new login, token or cross-site cookie: the upload is an ordinary same-site request from the app page.

**Server:**
- `POST /api/problems/:contestId/:index/capture`: signed-in, CSRF, rate-limited (10 per 10 min per user), body cap 600 KB. It runs the existing `parseStatements`, requires the page URL and the parsed index to match `:contestId/:index`, and requires at least the title and limits. Then it stores the result and returns the statement, as `GET` does.
- Migration 0020: `cf_statement_captures(user_id → users on delete cascade, contest_id, problem_index, payload jsonb, extension_version, captured_at)`, primary key (user_id, contest_id, problem_index). It is separate from `cf_statements` so a capture can never overwrite the server's own cache.
- `GET /api/problems/:c/:i` order: server cache, then the reader's own capture (per D65), then the live fetch. The response says `source: "codeforces" | "capture"`, and a captured statement shows "Captured from your browser on <date>".
- Rendering is unchanged: the statement still goes through `sanitizeStatement` (DOMPurify) and images through the `/api/cf-image` allowlist. If Codeforces images are challenged too, they show as links, not broken boxes.

**Extension files:** `manifest.json` (permissions: `host_permissions` for `https://codeforces.com/problemset/problem/*`, `https://codeforces.com/contest/*/problem/*` and the app origins `https://13-201-24-74.sslip.io/*` and `http://127.0.0.1:5000/*`; nothing else), `codeforces.js`, `app.js`, `background.js`, and `README.md` with the install steps.

**Tests:**
- Capture endpoint: saved fixture accepted; index mismatch, URL mismatch, oversized, non-statement HTML and missing CSRF refused; rate limit; one student's capture is invisible to another (D65); captures deleted with the user; a capture never replaces a `cf_statements` row.
- `GET` precedence and the `source` field.
- Extraction: the content script's pure `extractStatement(document)` runs against the saved `tests/fixtures/codeforces` pages.
- Workspace: blocked panel with and without the extension marker; samples fill from a capture.
- Manual check in Chrome against the live site before calling it done.

**Done when:** on the live site, a student with the extension opens a blocked problem, clicks once, passes any Cloudflare check themselves, and sees the statement and samples in the workspace. A student without it still has the paste fallback. All of it works with no change to how the server talks to Codeforces.

**Decisions (user, 2026-12-24):**

| # | Decision | Rejected |
|---|---|---|
| D65 | **A captured statement is visible only to the student who captured it.** Statements belong to Codeforces and the problem authors, and a shared copy could be altered by whoever sent it. | Shared with the student's clubs; a site-wide cache |
| D66 | **Tabs opened from the workspace (`#cpteam`) send automatically;** any other Codeforces tab needs the **Send to myicpcteam** button. The workspace click is the user action. | Always need the button |
| D67 | **Pilot students load the extension unpacked** from `extension/`, with a one-page guide. The Chrome Web Store comes after the pilot. | Chrome Web Store now |

**Not in this phase:** Firefox, mobile browsers, Gym/private problems, capturing editorials or tutorials, and serving the open-r1 dataset statements (still "never served to clients").

## Product redesign (user feedback, 2026-12-19)

**The feedback:** the app reads like a text-heavy single page. It doesn't feel like a club's own space, and it doesn't tell a student where they stand or what to work on. The goal is a production-grade product the user plans to run as a startup.

**Decisions (user, 2026-12-19):**

| # | Decision | Rejected |
|---|---|---|
| D44 | Start with the landing site (front page, About, Contact) and a focused dashboard ("Welcome, <CF handle>", status, what to work on next) | Practice workspace first; club world first |
| D45 | An AI coach (Socratic, like INDEX_0's "Coach / Ask Zero") is planned as its own phase on the Claude API, with a per-user daily limit and a hard monthly dollar cap. No paid call happens until the user approves that phase's budget | Leave the AI coach out |
| D46 | Codeforces statements stay on Codeforces. CF sends `X-Frame-Options: SAMEORIGIN` and answers automated requests with a Cloudflare 403 (checked 2026-12-19), and copying statements would republish CF content. The practice screen shows a problem card (name, rating, tags, notes, timers) and "Open on Codeforces" | Club-written problems only |
| D47 | The in-app editor runs code on sample tests, through the existing sandboxed runner (`server/reasoning/runner.ts`: bwrap, CPU/memory caps), with rate limits. The real verdict still comes from submitting on Codeforces | Editor only |

**Phases:** each phase gets its own review before it is built.
- **U1. Landing and dashboard** (D44).
  - Public front page, About and Contact with production copy.
  - The dashboard: greets the student by CF handle, then shows rating vs target, streak, the weakest topics from the C2 skill model, today's plan and one clear next action. Short text, big numbers.
- **U2. Practice workspace** (D46, D47). One screen holds:
  - a problem card;
  - a code editor (C++/Python/Java, Vim mode) that runs sample tests;
  - Markdown notes;
  - the existing thinking and implementation timers.
- **U3. AI coach** (D45), once its budget is approved. It works inside U2 and gives hints from the student's code and notes without revealing a solution.
- **U4. Analytics.** Reasoning Profile and Progress become charts from live data:
  - a rating line;
  - a topic radar or pie of skill;
  - solves per tag;
  - a projection to the target date, with its evidence.
- **U5. Club world.** A club home with its own look:
  - club chat;
  - an in-club leaderboard by streak and per-tag consistency, not rating (cross-club boards stay excluded per AGENTS.md);
  - blitz 1v1 and virtual contests (this absorbs C4).
- **U6. Sheets gallery.** Sheets become Notion-style cards:
  - a colour, wallpaper and sticker per sheet;
  - a completion pie, like AtCoder Problems' training view.
  - **Built-in lists:**
    - **Auto-tracked:** AtCoder Beginners Bootcamp, and Codeforces-based lists.
    - **Manual tick-off only:** Blind 75, NeetCode, and Striver's sheet. These are LeetCode-based, so they can't be auto-tracked. Each list's licence is checked before it's bundled.
- **U7. Settings.**
  - Focus topics: pick tags (e.g. graphs, dp) and get a 50–60 problem plan at the target rating, through the C2 recommender.
  - Appearance: accent colour and background wallpaper, like Theme Studio for Codeforces.

### U1 design review (2026-12-20)
- **Starting score:** 2/10 for design completeness.
- **Mockups:** none, because no image API key is set.
- **Outside voice:** a Claude subagent completed with 19 findings. Each was adopted below or folded into required work. Codex was unavailable.
- **How this was decided:** D48–D57 were answered one by one. The user then said "go as you recommend" (2026-12-20), so D58 was auto-decided on that instruction.

**Decisions:**

| # | Decision |
|---|---|
| D48 | **Dashboard order:** (1) greeting strip: sticker "WELCOME, <CF handle>", then one mono line: rating → target by date · streak; (2) one "Do this next" block; (3) three different status blocks: rating trend sparkline, focus topics (3 weakest tags from the skill model, computed in any recommender mode), consistency (streak plus the last 7 days); (4) smaller row: next club assignment, top sheet progress. The journal moves to Progress. |
| D49 | **Front page:** ink hero ("Run your school's competitive programming club", "Start a club", "Join with an invite code"); "How a day looks" (the real Today card with demo data); For students / For mentors; real proof only (7.7M attempts, AUC 0.80 vs 0.74); FAQ (password, data, judging, cost); a closing CTA; footer with About, Contact, Privacy, Terms, GitHub. Indexed, with FAQ JSON-LD. |
| D50 | **Cost:** "Free for students and clubs during the beta. No card needed." |
| D51 | **Next-action rule**, first match wins: no handle → connect; sync failed → retry; no goal → set target; not planned → build today's plan; in progress → resume; problems left → start the next one; all done → "Done for today. Streak is safe." plus an extra problem on the weakest tag; rest day → "Rest day. Back <next day>". |
| D52 | **Onboarding:** a 3-step /welcome after sign-up (handle with a live rating preview, target presets, first plan); every step skippable, with "1/3" progress. |
| D53 | **Routes:** /, /about, /contact, /privacy and /terms are public, with their own header and footer. Signed-in users see the front page with "Open dashboard". Sign-in goes to the `?next=` page or /dashboard; sign-up goes to /welcome. |
| D54 | **Contact:** messages are stored in `contact_messages`, rate-limited, with a honeypot field. An operator command reads them. No email server. |
| D55 | **Copy rule:** "effort yes, promises no". Disclaimers move into an (i) tooltip. |
| D56 | **Navigation:** Home, Today, Profile, Clubs, Sheets, Progress, Settings. The handle sits at the top of the sidebar in its CF rank colour. |
| D57 | **Brand:** one constant (`shared/brand.ts`), still "CF Reasoning Trainer" until renamed. |
| D58 | **Responsive and accessibility:** at 375px, one column, the CTA full width above the fold, and numbers at 36px; three blocks per row from 768px; front-page CTAs stacked at 48px; the public header collapses to a menu; targets ≥ 44px; contrast ≥ 4.5:1; landmarks and a skip link; text alternatives for charts. |
| — | **State matrix (adopted):** loading, no handle, first sync, sync failed, partial history, unrated, no goal, goal reached, deadline passed, zero solves, per-block errors; Contact form states; signed-in front page. |
| — | **DESIGN.md amended (adopted):** Persuade surfaces, the hero pattern, display ≤ 4.5rem, width ≤ 1100px, one sticker-settle motion, big-number tiles, the copy rule. |

**Required work for these decisions** (from the outside voice):
- the consistency time zone falls back to the browser's zone when there is no goal (F17);
- greet with the handle in its real case (F14);
- the rating sparkline uses the existing `ratingHistory` in the profile snapshot (F12).

**Implementation Tasks (U1):**
- [x] **U1-T1:** brand constant, DESIGN.md amendment, public header/footer layout, and the routes for /, /about, /contact, /privacy, /terms.
- [x] **U1-T2:** front page per D49 and D50, About, Privacy, Terms copy.
- [x] **U1-T3:** contact API (migration 0015, rate limit, honeypot) and the operator command.
- [x] **U1-T4:** `GET /api/training/skill` (owner-only; computed in any recommender mode) and the consistency `?tz=` fallback.
- [x] **U1-T5:** dashboard per D48, D51 and the state matrix; nav per D56.
- [x] **U1-T6:** /welcome onboarding per D52; auth redirects per D53.
- [x] **U1-T7:** tests, then a browser check at desktop and 375 px.

**U1 build notes (2026-12-20).** Built as planned. Two findings from the browser check changed the rules: a generated plan with no problems in it now shows "Open today's plan" instead of "Done for today. Streak is safe." (it is not a finished day), and the dashboard hero stacks below 1280 px because the greeting broke mid-word beside the action at laptop widths. The contact rate limit counts rejected attempts too, so a bot cannot probe the validator. 178/178 tests, verify:files clean, browser-checked at desktop and 375 px on a throwaway database. Not committed; migration 0015 not applied to the local database.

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

## C2 eng review (2026-12-14)

Target: Phase C2 of this plan (the skill model and daily recommendations), checked against the existing code at c4ee59d. The C2 plan text above is unchanged; approved amendments are recorded in the decision ledger below.

### C2 scope record

- **Feature answers:** no feature cuts proposed. Every C2 item is needed for its "Done when" line.
- **Structure:** smaller arrangement (D33, answered 2026-12-14).
- **Accepted scope:**
  - `shared/` holds two named ranges: `TRAINING_RATING_RANGE` (800–3500) and `REASONING_RATING_RANGE` (1200–2000).
  - These switch to the training range: training paths, catalog summary and list, goal input, the three training DB checks, and client text.
  - The five reasoning files (backfill, coverage, knowledge, service, dataset) stay untouched, per D8.
  - `lookahead.ts` clamps its window to the reasoning range.
  - There is one new model module, `server/training/skill-model.ts`, and one script, `script/skill.ts`, with `fit` and `eval` subcommands.
  - About 18 files, 2 new modules.
- **Pending remedies:** R5–R11 (F1–F7).
- **Scope Challenge result:** scope accepted as-is. The smaller arrangement keeps every feature.

### C2 Scope Challenge findings

1. **F1** [CRITICAL] (confidence: 9/10) `server/training/planner.ts:120`. "Beat today's rule-based planner on log loss / AUC" can't be measured as written.
   - The planner emits a ranking score, not a probability: `const score = 30 - Math.abs(item.rating - preferredRating) / 5 + recency - ...`.
   - The score depends on training-timer history (`bandPerformance`, planner.ts:31), which public submission data does not have.
2. **F2** [CRITICAL] (confidence: 9/10) `server/codeforces/profile.ts:45`. There's no data source for the global priors or for a meaningful evaluation.
   - Submissions exist only for handles connected in this app (`sync(userId, rawHandle)`), which is a handful of users locally.
   - A public dataset exists: `denkCF/UsersCodeforcesSubmissionsEnd2024`. It has about 15k anonymized users, with verdict, problem rating and time, under CC BY 4.0. [Layer 2, web search 2026-12-14; schema not yet verified locally]
3. **F3** [CRITICAL] (confidence: 9/10) `client/src/pages/clubs.tsx:102`. The plan's "a reason a mentor can read" contradicts the C1 privacy promise (D31): `<li>Daily plan</li>` is listed under "Never shared".
4. **F4** [INFORMATIONAL] (confidence: 8/10) The plan doesn't say where θ lives.
   - All submissions are already stored per profile (`server/codeforces/profile.ts:97`), so θ can be recomputed deterministically.
   - A persisted table adds a second owner of derived state (red flag 5).
5. **F5** [INFORMATIONAL] (confidence: 9/10) Tags never get filled for existing rows, for two reasons:
   - The catalog refresh skips for a week (`server/codeforces/catalog.ts:27`: `Date.now() - state.refreshedAt.getTime() < WEEK) return summary();`).
   - Submission sync inserts problems with `onConflictDoNothing()` (`server/codeforces/profile.ts:109`).
   - Tags are also dropped at parse time: `cfProblemSchema` has no `tags` (`server/codeforces/types.ts:6`).
6. **F6** [INFORMATIONAL] (confidence: 7/10) The plan doesn't define the "flag" (C2 "Done when"). The config has no feature flags today (`server/config.ts`).
7. **F7** [INFORMATIONAL] (confidence: 7/10) Independent per-tag θ is sparse for beginners, who have a few attempts per tag. The plan's "combines its tag skills" leaves the combination rule open.

### C2 reality rows

| Premise | Claim | Receipt | Verdict |
|---|---|---|---|
| P1 | Tags are not stored | server/db/schema.ts (cfProblems has no tags column); server/codeforces/types.ts:6 | true |
| P2 | Range 1200–2000 is enforced in DB checks | server/db/schema.ts:120,146,226; migrations/0002_training_engine.sql:26,50 | true |
| P3 | Goal input caps target at 2000 | shared/training.ts:13 | true |
| P4 | Planner time budget is reusable as is | server/training/planner.ts:75-107 | true |
| P5 | Reasoning paths hard-code 1200–2000 | server/reasoning/backfill.ts:45, coverage.ts:40, knowledge.ts:7, service.ts:52, dataset.ts:151 | true |
| P6 | Lookahead derives its window from the planner band | server/training/lookahead.ts:23-24 | true |
| P7 | A public anonymized submissions dataset exists | dataset card read by the outside voice 2026-12-14: one CSV, 17.6M rows, 135 MB zip, no tags | true (local schema check in T0) |

unverified=0

- REALITY: premise-table pass 7 premises, 0 unverified (P7 settled by the dataset card) cf-reasoning-trainer/server/training/lookahead.ts:24
- REALITY: already-done pass origin/main has no C2 work since 2026-12-12 (git log origin/main -- server shared) cf-reasoning-trainer/server/training/planner.ts:120
- REALITY: surface-check pass Named routes and scripts exist or are proposed: planToday (server/training/service.ts:113), problemset.problems via client.problemset (server/codeforces/catalog.ts:35); script/skill.ts proposed cf-reasoning-trainer/server/codeforces/catalog.ts:35
- REALITY: binding-decisions finding The plan's mentor-readable reasons conflict with D31's "Daily plan never shared"; D8 is kept by D33 cf-reasoning-trainer/client/src/pages/clubs.tsx:102
- REALITY: numbers pass The file counts (~25 vs ~18) are [estimated] from the grep of range literals; stretch band 0.4–0.7 is a plan input, not measured cf-reasoning-trainer/server/training/planner.ts:83
- REALITY: deferred-asks pass No linked issue; the plan's C2 bullets are all kept (no cuts) cf-reasoning-trainer/docs/CLUB_PLATFORM_PLAN.md:40
- REALITY: pr-count pass Default one PR per wave (no .gstack/ship-policy.json); C2 is one PR on top of PR #5 cf-reasoning-trainer/docs/CLUB_PLATFORM_PLAN.md:29

### C2 decision ledger

#### R5: what "beats the baseline" means (F1)
Finding: F1, CRITICAL, 9/10, server/training/planner.ts:120, reviewer: Claude (this review)
Plan baseline: "the model must beat today's rule-based planner on log loss / AUC for predicting solves" (C2 Evaluation bullet)
Runtime evidence: planner.ts:116-123 produces an additive ranking score with no probability. Its band input needs training-timer history (planner.ts:31-56), which public data lacks.
Comparison grid:

| Choice | Current | A | B |
|---|---|---|---|
| R5 prediction baseline | rule-based planner (not a probability) | rating-only Elo, P = 1/(1+10^((b−r)/400)), r = the user's rating at the attempt, plus a constant base rate | planner score calibrated by a logistic fit on the train split |
| R5 pass bar | beat planner on log loss/AUC | skill model beats rating-only Elo on both log loss and AUC on a time-split held-out set | skill model beats the calibrated planner score on both |
| R5 planner comparison | — | separate pick-level check: on held-out days, the solve rate of planner picks vs model picks among attempted problems (reported, not a gate) | none beyond B |
| R6–R11 | pending | pending | pending |

Question D34:
D34 — What should the C2 model have to beat?

Project: cf-reasoning-trainer, Phase C2.
ELI10: The plan says the new model must beat "today's planner" at predicting solves. The planner never predicts a chance of solving. It only sorts problems by a points score that partly comes from timer data that public data doesn't have. So we need a fair yardstick that actually outputs a probability.
Stakes: a yardstick that can't be computed makes the "Done when" line impossible to check, or quietly redefined later.
Recommendation: A, because rating-only Elo is the strongest simple baseline. Codeforces defines problem ratings on that scale, so beating it shows the tag skills add real signal.
Header: Baseline
Options:
A) Rating-only Elo baseline (Recommended)
Gate: the skill model beats rating-only Elo (and a constant rate) on log loss and AUC on later, held-out submissions. The planner's picks get a separate solve-rate comparison in the report, as information, not a gate. CC ~15 min extra. Low risk.
B) Calibrated planner score
Fit a logistic curve to the planner's score and use that as the yardstick. The timer-history part of the score is missing in public data, so it degrades to "distance from the band". It is weaker and harder to explain. CC ~30 min.

State: approved
Actual answer: A) Rating-only Elo baseline. An authorized auto-decision: on 2026-12-14 the user answered D34 with "continue without asking me anything", so the recommended option is taken.
Accepted scope: The gate is that the skill model beats rating-only Elo (and a constant base rate) on both log loss and AUC, on a time-split held-out set. The planner's picks get a solve-rate comparison in the report, as information, not a gate.
History: none

#### R6: data for global priors and evaluation (F2)
Finding: F2, CRITICAL, 9/10, server/codeforces/profile.ts:45, reviewer: Claude
Plan baseline: "Global priors are fitted offline on public submission data"; "on held-out later submissions" (no source named)
Runtime evidence: only handles connected in this app have submissions. The public dataset's schema and size are unverified (P7).
Comparison grid:

| Choice | Current | A (taken) | B |
|---|---|---|---|
| R6 source | unnamed | `denkCF/UsersCodeforcesSubmissionsEnd2024` (CC BY 4.0), joined to tags from `cf_problems` | the CF API `user.status` for a sampled handle list, throttled to 1 call per 2 s |
| R6 storage | — | raw files in a gitignored `data/` folder; only `server/training/skill-priors.json` (tag offsets and fit metadata) and `docs/SKILL_MODEL_EVAL.md` are committed | same |
| R6 download gate | — | the download needs the user's explicit yes at build time, stating file name, source and size | same |

Question D35 (not sent: the user asked for no questions, 2026-12-14). Header: Data source. Options: A) Public dataset (Recommended): the dataset is anonymized, licensed and already collected, so there is no API load and no handle list to build. B) CF API sample: live, but rate-limited, and it stores third-party handles.
State: approved
Actual answer: A) Public dataset, an authorized auto-decision (same user instruction).
Accepted scope:
- `script/skill.ts fit` reads the dataset from `data/`, fits the tag offsets and writes `skill-priors.json`.
- `eval` writes the report.
- If the schema check at build time finds no usable verdict, problem or time columns, stop and report back. Do not fall back silently.
History: none

#### R7: who sees a pick's reason (F3)
Finding: F3, CRITICAL, 9/10, client/src/pages/clubs.tsx:102, reviewer: Claude
Plan baseline: "Every pick carries a reason a mentor can read"; C1 D31: daily plan "Never shared"
Runtime evidence: the clubs controller exposes no training data to mentors.

| Choice | Current | A (taken) | B |
|---|---|---|---|
| R7 reason visibility | mentor-readable (plan) vs never shared (D31) | student only in C2; mentor visibility decided in C5, together with new consent and sharing-page text | expose reasons to mentors now and rewrite D31 |

State: approved
Actual answer: A) Student only, an authorized auto-decision.
Accepted scope: the reason is stored on `training_assignments.reason` and shown on Today's training. Nothing new goes on any `/api/clubs` route. The C5 plan gets a note.
History: none

#### R8: where θ lives (F4)
| Choice | Current | A (taken) | B |
|---|---|---|---|
| R8 θ storage | unspecified | a pure function recomputes θ on demand from stored submissions (`skill-model.ts: fitStudent(attempts, priors)`) | a persisted `user_skills` table updated on every sync |

State: approved
Actual answer: A) Recompute on demand, an authorized auto-decision.
Accepted scope: no new table. The same function serves the planner, the eval script and later the C5 views. Persisting is revisited only if a measured club view is slow.
History: none

#### R9: tags storage and backfill (F5)
| Choice | Current | A (taken) | B |
|---|---|---|---|
| R9 storage | none | `cf_problems.tags text[] not null default '{}'` | a join table `problem_tags` |
| R9 backfill | refresh skipped for 7 days | migration 0013 sets `cf_catalog_state.refreshed_at = null`, so the next refresh is unconditional; submission upsert updates tags when they are non-empty | manual forced refresh |

State: approved
Actual answer: A, an authorized auto-decision.
Accepted scope:
- `cfProblemSchema` gains `tags: z.array(z.string().max(64)).max(32).default([])`.
- The catalog upsert sets tags.
- Submission persistence changes from do-nothing to update-tags-when-the-incoming-list-is-non-empty.
History: none

#### R10: the flag (F6)
| Choice | Current | A (taken) | B |
|---|---|---|---|
| R10 flag | undefined | server config `RECOMMENDER=rules|skill`, default `rules`, read in `readConfig` | per-user toggle in goal settings |
| R10 audit | — | `training_assignments.strategy` (`rules`|`skill`) and `reason` are recorded per pick | none |

State: superseded by the reopened record under "C2 Outside voice"
Actual answer: A, an authorized auto-decision.
Accepted scope: as in column A. Existing rows default to `rules`.
History: none

#### R11: model shape (F7)
| Choice | Current | A (taken) | B |
|---|---|---|---|
| R11 shape | per-tag θ, combination open | θ_tag = θ_global + δ_tag. δ_tag starts at the global prior offset and is shrunk by n/(n+k); k is fitted. A multi-tag problem uses the mean δ of its tags; `*special` is ignored; an untagged problem uses θ_global | independent θ per tag, min over tags |
| R11 start | — | θ_global starts at the student's earliest known CF rating, else 800 | same |
| R11 update | Elo-style | K-factor Elo over attempts in time order. One attempt is the first submission per (student, problem): solved if any OK, otherwise failed | same |

State: superseded by the reopened record under "C2 Outside voice"
Actual answer: A) Global plus shrunk tag offsets (multi-concept Elo, Pelánek), an authorized auto-decision.
Accepted scope: as in column A, with K and k fitted by `skill fit` and stored in `skill-priors.json`.
History: none

#### R12: how the skill model plugs into the planner (A1)
| Choice | Current | A (taken) | B |
|---|---|---|---|
| R12 seam | — | `recommendDay` takes an optional `rank` strategy for the new-problem loop (planner.ts:109-130). Capacity, carry-over and minutes are unchanged | a separate `recommendSkillDay` that copies the carry and capacity logic |

State: approved
Actual answer: A) Injected ranker, an authorized auto-decision.
Accepted scope: as in column A, plus the A2 eligibility and fallback rules below.
History: none

### C2 1. Architecture review

**Two shapes.**
- **Shape A (picked, R12):** `skill-model.ts` exposes `fitStudent(attempts, priors) → Skills`, `predict(skills, problem) → p` and `explain(skills, problem) → string`. The planner gets a `rank` callback.
- **Shape B:** a second planner, `recommendSkillDay`, with its own capacity and carry logic. B duplicates about 60 lines of carry and capacity rules (red flag 6, two ways to do one task).
- A hides the whole model behind three functions and leaves one owner for time budgets.

**Flow.**
```
planToday (service.ts)
  ├─ load goal, profile, assignments, submissions, candidates (rating in TRAINING_RATING_RANGE, has url)
  ├─ config.RECOMMENDER === "skill"?
  │    ├─ no  → recommendDay(input)                      strategy=rules
  │    └─ yes → attempts = firstAttemptPerProblem(submissions)
  │             skills = fitStudent(attempts, priors)
  │             recommendDay(input, rank = stretchRanker(skills))
  │               ├─ eligible: not solved (CF or training), not recently assigned, rating known
  │               ├─ p in [0.4,0.7] → score by purpose target p, weak-tag weight, target-rating pull
  │               ├─ none → widen to [0.3,0.8]
  │               └─ none → rules ranking for that slot, strategy=rules, reason "no problem in stretch band"
  └─ insert assignments with strategy + reason
script/skill.ts fit  : dataset (data/, gitignored) → tag offsets, K, k → server/training/skill-priors.json
script/skill.ts eval : time split → constant | rating-only Elo | skill model → docs/SKILL_MODEL_EVAL.md
```

Findings:
- **A1** [INFORMATIONAL] (confidence: 8/10), server/training/planner.ts:109-130. The ranking is the only part to replace. Approved through R12.
- **A2** [INFORMATIONAL] (confidence: 8/10), server/training/planner.ts:111-113. In skill mode the band window `lower`..`upper` must not filter candidates, because P(solve) selects instead. The model also needs a known rating, since b comes from it.
  - Approved (auto): skill mode uses the TRAINING range as its window.
  - Fallback ladder as in the flow above. Every fallback is visible in `strategy` and `reason`.
- **A3** [INFORMATIONAL] (confidence: 9/10), server/training/lookahead.ts:24. `bandOf` widens with the training range, so the lookahead must clamp to `REASONING_RATING_RANGE` or it will send keys outside 1200–2000 into the frozen pipeline. Covered by D33.
- **Red flags:**
  - Hand-synced range list (flag 8): fixed by D33.
  - Elo formula in two places (flag 2): the eval script imports `predict` from `skill-model.ts`, and the baseline uses the same function with tag offsets turned off.
  - No other flags.
- **Security:** reasons contain only the student's own data and stay off club routes (R7). No new route. The dataset holds anonymized handles; none are stored in the DB.
- **Production failure:** a student with no submissions gets θ_global = CF rating or 800, so picks fall at b ≈ θ. Tested.

Dispositions: A1 approved (R12), A2 approved (auto), A3 approved (D33).

### C2 2. Code quality review
- **Q1** [INFORMATIONAL] (confidence: 9/10), client/src/pages/progress-history.tsx:54, `Array.from({ length: 9 }, (_, i) => 1200 + i * 100)`. 800–3500 would make 28 tiles. Show only bands with attempts plus the current band.
- **Q2** [INFORMATIONAL] (confidence: 9/10), client/src/pages/training-settings.tsx:36, `min={1200} max={2000}` and the "covers 1200–2000" text. Take both from `TRAINING_RATING_RANGE`.
- **Q3** [INFORMATIONAL] (confidence: 9/10), client/src/pages/todays-training.tsx:44, the "rated 1200–2000 problems available" text. Take it from the constant.
- **Q4** [INFORMATIONAL] (confidence: 7/10), server/training/planner.ts:11. Skill picks keep the purpose enum so the UI and the history keep working:
  - growth targets p ≈ 0.45;
  - speed targets p ≈ 0.70;
  - weakness targets the most negative δ tag at p ≈ 0.55.
- **Q5** [INFORMATIONAL] (confidence: 8/10), server/training/planner.ts:83. The carry-over `catalog` filter also hard-codes 1200–2000, so it switches to the training range. Otherwise carried 900-rated work would be dropped.

Dispositions: Q1–Q5 approved (authorized auto-decision).

### C2 3. Test review
Framework: Node test runner with real disposable Postgres (`tests/helpers.ts`).

```
CODE PATHS                                              USER FLOWS
[+] server/training/skill-model.ts (new)                [+] Today's training, RECOMMENDER=skill
  ├── fitStudent()                                        ├── [GAP] picks carry strategy=skill + reason text
  │   ├── [GAP] no attempts → θ = rating or 800           ├── [GAP] 900-rated beginner gets 800–1100 picks
  │   ├── [GAP] solve raises θ_tag, fail lowers it        └── [GAP] reason not exposed on /api/clubs routes
  │   └── [GAP] shrinkage: 1 attempt moves δ less than 20 [+] Goal settings
  ├── predict()                                           ├── [GAP] target 800 and 3500 accepted, 799/3501 rejected
  │   ├── [GAP] untagged → global; *special ignored       └── [GAP] progress tiles show only bands with data
  │   └── [GAP] multi-tag uses mean δ                    [+] RECOMMENDER=rules (default)
  └── explain() [GAP] "DP skill 1380 vs problem 1500: 52%"  └── [★★★ TESTED] tests/training.test.ts (regression)
[+] planner.ts recommendDay(rank)
  ├── [★★★ TESTED] rules path unchanged — tests/training*.test.ts
  ├── [GAP] stretch band → widen → rules fallback with reason
  └── [GAP] never picks a CF-solved or recently assigned problem in skill mode
[+] catalog/profile tags
  ├── [GAP] refresh stores tags; migration forces next refresh
  └── [GAP] submission upsert fills tags of an existing tagless row
[+] lookahead clamp [GAP] band 900 → window stays inside 1200–2000
[+] script/skill.ts
  ├── [GAP] fit on a 3-user fixture writes valid priors JSON
  └── [GAP] eval time split: no attempt in test precedes train cutoff; report has 3 rows
COVERAGE: 1/19 paths tested | QUALITY: ★★★:1 | GAPS: 18 (0 E2E, 0 eval)
```

Planned tests (all fast behavior tests; LLM eval scope is none, because the pipeline is frozen):
- `tests/skill-model.test.ts`:
  - Value: protects=fitStudent/predict/explain contract; fails_when=Elo sign, shrinkage or tag mean breaks; why_new=no model exists; seam=none; no_claim=real-data calibration (fixture only).
- Extend `tests/training.test.ts` with skill-mode planToday cases:
  - Value: protects=skill picks exclude solved and recent problems, carry strategy and reason, and fall back; fails_when=eligibility or fallback regresses; why_new=only rules mode is covered; seam=config flag (a production caller needs it); no_claim=pick quality.
- Extend `tests/codeforces.test.ts`:
  - Value: protects=tags parse, store and backfill; fails_when=tags dropped or never refreshed; why_new=tags are new; seam=none; no_claim=live CF API (mock client).
- Extend `tests/security.test.ts`:
  - Value: protects=migration pin 14, DB checks 800–3500, and the reason absent from club responses; fails_when=check or privacy regresses; why_new=new range and column; seam=none; no_claim=none beyond protects.
- `tests/skill-script.test.ts`:
  - Value: protects=time-split integrity and report shape; fails_when=leakage across the split; why_new=new script; seam=none; no_claim=real dataset results.
- Lookahead clamp: extend `tests/lookahead-verification.test.ts`:
  - Value: protects=the frozen pipeline range; fails_when=the window leaves 1200–2000; why_new=the band can now be below 1200; seam=none; no_claim=none.
- Regression (CRITICAL): rules mode is unchanged. The existing training tests stay green untouched apart from range text.

Tests made obsolete: none. `tests/ui.test.ts` range text assertions are updated, not retired.

### C2 4. Performance review
- **P1** [INFORMATIONAL] (confidence: 6/10, scale estimated), server/training/service.ts:131-140. Widening to 800–3500 grows candidate rows from about 6k to about 9k [estimated]. The model then fits over all of a student's submissions (up to a few thousand). Both run once per planToday under the user advisory lock, which is acceptable. No index needed.
- **P2** [INFORMATIONAL] (confidence: 7/10), script/skill.ts. The dataset may be several GB [estimated, size unverified]. `fit` and `eval` must stream rows and keep only per-user running state, never load the file whole. If the format is Parquet, one small reader devDependency is allowed for the script only, named at build time.

Dispositions: P1 accepted as is; P2 approved (auto).

### C2 Outside voice (native fallback, 2026-12-14)
Codex was skipped because of a known pin to an unavailable model (learning codex-model-unusable). A Claude Plan subagent completed within the five-minute window, with VERDICT: FINDINGS (12 findings). It read the dataset card, which settles P7:
- one CSV, 17.6M rows, 135 MB zipped;
- columns `handle` (anonymized), `rating_at_submission`, `problem_rating`, `id_of_submission_task` (e.g. `2034G1`), `verdict`, `time`;
- no tags and no participant type.

All of the dispositions below are authorized auto-decisions: the user said "continue without asking me anything" on 2026-12-14. Reopened choices keep their earlier values in History.

| # | Sev | Finding | Disposition |
|---|---|---|---|
| OV1 | Critical | The skill model starts cold, while the baseline uses `rating_at_submission`, so the model can lose by construction | Accepted: reopens R11 (below) |
| OV2 | High | One "attempt" is undefined (4 WA + AC = 4 losses?) | Accepted, R13 |
| OV3 | High | The model learns P(solve \| submitted), not P(solve \| assigned) | Accepted, R14 |
| OV4 | High | The dataset has no participant type | Accepted, R13 (all participant types, online too) |
| OV5 | High | The join and the baseline are unproven, and there's no plan if the gate fails | Accepted, R15 and task T0 |
| OV6 | High | Band, purpose and progression semantics in skill mode; the UI band tells a different story from the picks | Accepted, R16 |
| OV7 | Medium | One global offset per tag likely ≈ 0 | Accepted: R11 priors per (tag, 200-point rating bucket); the "start sensibly" claim stands only if eval shows the gain |
| OV8 | Medium | Eval leakage | Accepted, R15 |
| OV9 | Medium | Streaming and toolchain for 17.6M rows | Accepted: Node, streaming `unzip -p` into a line reader, per-user compact state; no new dependency (CSV, not Parquet) |
| OV10 | Medium | The lookahead window is empty outside 1200–2000 | Accepted: the lookahead returns `{ status: "out_of_reasoning_range" }` with no keys, and the CLI prints it |
| OV11 | Medium | A server-wide flag can't compare strategies | Accepted: reopens R10 (below) |
| OV12 | Low | Reason wording; CF-failed problems; narrow tag upsert; silent tag backfill; unused `trainingEligible` | Accepted, R17 |

#### R11 (reopened by OV1, OV7)
History: the first approval (2026-12-14) started θ_global at the earliest CF rating and updated it by Elo from submissions, with one global prior offset per tag.
State: approved
Actual answer: an authorized auto-decision (OV1, OV7).
Accepted scope:
- θ_global(t) = the student's rating at time t plus a learned per-user residual ρ. Locally the rating comes from `cf_rating_changes`; offline from `rating_at_submission`. With no rating, use 800.
- ρ is updated Elo-style.
- θ_tag = θ_global + δ_tag, shrunk by n/(n+k) toward a prior δ per (tag, 200-point rating bucket).
- A multi-tag problem uses the mean δ, `*special` is ignored, and an untagged problem uses θ_global.
- With ρ = δ = 0 the model equals the baseline, so the gate measures what tags and residuals add.

#### R10 (reopened by OV11)
History: the first approval was a server-wide `RECOMMENDER=rules|skill` flag, default `rules`.
State: approved
Actual answer: an authorized auto-decision (OV11).
Accepted scope:
- `RECOMMENDER=rules|skill|split`, default `rules`.
- `split` assigns a user to a strategy by a deterministic hash of the user id.
- `strategy` and `reason` are stored per pick, so the report can compare live solve rates per strategy once data exists.

#### R13: one attempt (OV2, OV4)
State: approved
Actual answer: an authorized auto-decision.
Accepted scope:
- One event per (user, problem), dated by its first counted submission. The outcome is solved if any OK arrives within 30 days of that date, otherwise failed.
- Verdicts COMPILATION_ERROR, SKIPPED, TESTING and null are dropped.
- All participant types count, offline and online alike, so training matches serving. Upsolve inflation is a documented limit.
- Problems without a rating are dropped.
- The same `toAttempts()` function in `skill-model.ts` serves the script and the server.

#### R14: training outcomes as evidence (OV3)
State: approved
Actual answer: an authorized auto-decision.
Accepted scope:
- Online, finished `training_assignments` are merged into the attempt stream:
  - solved independently with no hint or editorial is a win;
  - solved with assistance, or unsolved, is a loss;
  - unfinished is ignored.
- A training row supersedes the CF event for the same problem.
- The report states that P is conditional on submitting, and that the stretch band will run harder than nominal.

#### R15: spike first, no leakage, pre-committed failure path (OV5, OV8)
State: approved
Actual answer: an authorized auto-decision.
Accepted scope:
- **T0 spike** runs before any schema work: download (with the user's yes), parse IDs with `^(\d+)([A-Z][0-9]?)$`, and report the tag match rate against `cf_problems` and the baseline log loss and AUC.
- **Splits:** a time cutoff, with priors, K and k fitted only before it; plus a user-disjoint 20% holdout.
- Rows with a missing or zero `rating_at_submission` are dropped from both arms, and the count is reported.
- **If the gate fails:** ship with `RECOMMENDER=rules` and commit the report showing the loss. C2 still counts as done for the data, ranges and model code, and the "beats the baseline" line is reported as not met.

#### R16: skill mode and the band UI (OV6)
State: approved
Actual answer: an authorized auto-decision.
Accepted scope:
- In skill mode the band filter is not applied (A2).
- `progression` is ignored, and the settings page says so.
- `purpose` maps to target p (Q4).
- `training_days.band` and the overview's current band are the 100-point bucket of θ_global.
- `bandPerformance` stats are still shown as history.

#### R17: small fixes (OV12)
State: approved
Actual answer: an authorized auto-decision.
Accepted scope:
- **Reason text:** names the tag with the lowest δ among the problem's tags and its evidence count, e.g. "dp: 1380 from 7 attempts vs problem 1500, 52%". With fewer than 3 attempts it says "mostly from your rating".
- **CF-failed unsolved problems:** stay eligible with their own p and get no extra penalty.
- **Submission tag upsert:** sets only `tags`, and only when the incoming list is non-empty.
- **Catalog summary:** gains `untagged` (count of in-problemset rows with empty tags), and Today's training shows a notice when that count is above 0 after a refresh.
- **`trainingEligible`:** deleted (unused: `grep` finds no callers).

### C2 T0 spike results (2026-12-14)
Dataset: `denkCF/UsersCodeforcesSubmissionsEnd2024@94ac693b`, downloaded with the user's approval. The zip's sha256 is `384c8280…846d`; the raw file is in gitignored `data/`. Command: `npm run skill -- spike` (cutoff 2024-01-01); it takes 50 s and peaks at 1.4 GB RSS [measured]. Output: `data/spike.json`.

- **Coverage:**
  - 17,607,999 rows; 14,957 users; 7,734,535 attempts after R13 collapsing.
  - Task-ID parse rate 99.63%. The unparsed IDs are bare numbers, `GP` and `Z*` indexes, which are not problemset problems.
  - Catalog match 89.27%; tag match 89.01%. That passes the 80% bar.
  - `rating_at_submission` varies for 14,934 of 14,957 users, so it is a true at-submission rating.
- **Selection bias, now measured:** among attempts the student submitted to, 92.4% are solved within 30 days (train set). Even 1000+ points above the student's rating, 77% are solved.

  | rating − problem | −1000 | −500 | −200 | 0 | +200 | +500 | +1000 |
  |---|---|---|---|---|---|---|---|
  | solve rate | 0.773 | 0.811 | 0.882 | 0.919 | 0.952 | 0.979 | 0.993 |

- **Baselines on held-out attempts:**

  | | by time (2.27M) log loss | AUC | by user (1.42M) log loss | AUC |
  |---|---|---|---|---|
  | constant rate | 0.2264 | 0.500 | 0.2466 | 0.500 |
  | raw rating Elo | 0.9025 | 0.742 | 0.8632 | 0.749 |
  | calibrated rating (σ(2.538 + 0.168·gap/100)) | **0.2083** | **0.742** | **0.2242** | **0.749** |

**What the spike changes (D35, approved by the user 2026-12-14: "Yes, adopt both"):**
1. **The R5 gate is too easy as written.** Raw Elo loses to a constant on log loss, so "beat rating-only Elo on log loss" is met by any calibrated model. Proposed gate: beat the *calibrated* rating-only baseline on both log loss and AUC, on both splits.
2. **The 0.4–0.7 stretch band can't exist on the data's own scale.** The data measures P(solve | the student chose to submit), and that never falls below about 0.77. Proposed:
   - Keep the stretch band on the Codeforces scale (raw Elo P 0.4–0.7, i.e. problems from about 150 above to 70 below the student's skill for the tag).
   - Label it in reasons as "Codeforces-scale", not "you will solve this X% of the time".
   - Use the calibrated model only for evaluation and ranking quality.

#### R5 (reopened by T0, D35)
History: D34 approved "beat rating-only Elo (and a constant rate) on log loss and AUC". T0 showed raw Elo loses to a constant on log loss (0.90 vs 0.23), so that gate was trivially met.
State: approved
Actual answer: D35 "Yes, adopt both" (user, 2026-12-14).
Accepted scope:
- **Gate:** the skill model beats the calibrated rating-only baseline σ(a + b·(rating − problem)/100), fitted on the train split, on both log loss and AUC, for both the time split and the user-disjoint split.
- **Today's numbers to beat:** time 0.2083 / 0.742; user 0.2242 / 0.749.
- **Stretch band:** stays on the Codeforces scale, raw Elo P 0.4–0.7 between the student's tag skill and the problem rating (about +150 to −70 points). The reasons say "Codeforces-scale chance", never a promise of a personal solve rate.
- **Calibrated probabilities:** used for evaluation only.

### C2 build notes (2026-12-14)
T2–T7 are built, but not yet committed. All 157 tests pass, and the 375 px layout was checked in a browser against a throwaway database.

- **Gate (D35): passed.** `docs/SKILL_MODEL_EVAL.md`, using priors fitted on train data only (`server/training/skill-priors.json`, 513 tag/bucket cells; learning rates 160/160, shrink 1).

  | Test set | Baseline log loss / AUC | Skill model |
  |---|---|---|
  | Later attempts | 0.2083 / 0.742 | 0.1888 / 0.799 |
  | Unseen users | 0.2242 / 0.749 | 0.2033 / 0.809 |

- **Honest ablation:** most of the gain is the per-student residual, which with tags off scores 0.1899 / 0.795 and 0.2046 / 0.805. Tags add about +0.004 AUC.
- **Found in the browser check and fixed:**
  - Low-evidence reasons said "mostly from your rating", although the population tag prior moves the number. They now say "estimated from your rating and similar students".
  - The dashboard showed the rule-based band while Today's training showed the skill band. In skill mode, the planned day's band now drives both.
- **Default:** `RECOMMENDER` stays `rules`. Set `RECOMMENDER=skill` or `split` to turn the model on.

### C2 NOT in scope
- Mentor-visible reasons and skill charts: C5, with a privacy decision (R7).
- Persisted skill table: only if a measured C5 view needs it (R8).
- Changing the frozen reasoning pipeline's range: D8 and D33.
- Per-user A/B of strategies: the flag is server-wide (R10).

### C2 What already exists
- Capacity, carry-over and minutes: `recommendDay` (reused through R12).
- Submission store and sync: `profile.ts` (reused; the upsert gains tags).
- Catalog refresh with advisory lock: `catalog.ts` (reused; gains tags).
- Open-r1 dataset tags are stored for editorials (`dataset.ts:214`), but they cover only dataset problems, so the CF API catalog stays the tag source.

### C2 Failure modes
| Path | Failure | Covered by | User sees |
|---|---|---|---|
| fitStudent | no submissions | test (θ = rating or 800) | normal picks near their rating |
| skill ranker | empty stretch band | test (widen, then rules) | picks with reason "no problem in stretch band" |
| tags backfill | refresh fails after migration | existing lastError path | "Last refresh failed"; model uses θ_global |
| priors JSON | missing or corrupt at boot | test: readConfig rejects RECOMMENDER=skill without valid priors | server refuses to start in skill mode (loud) |
| eval | dataset schema mismatch | stop and report (R6) | build stops; no silent fallback |
No critical gaps.

### C2 Worktree parallelization strategy
| Step | Modules touched | Depends on |
|---|---|---|
| S1 ranges, tags, migration | shared/, server/db, server/codeforces, migrations, client pages | — |
| S2 skill model + script | server/training (new file), script/ | — (uses fixtures) |
| S3 planner wiring and flag | server/training, server/config | S1, S2 |
T0 runs first, alone. Then Lane A: S1 and Lane B: S2. Launch A and B, merge both, then S3. Conflict flag: both touch `server/training` (B adds a new file only).

### C2 Implementation Tasks
- [x] **T0 (P1, human: ~3h / CC: ~20min)**: spike before schema work, per R15. Done 2026-12-14; see "C2 T0 spike results".
  - Ask the user to approve the download: denkCF/UsersCodeforcesSubmissionsEnd2024, one CSV zip, ~135 MB, from Hugging Face.
  - Report the ID parse rate, the tag match rate and the baseline log loss and AUC.
  - Surfaced by: OV5.
  - Files: script/skill.ts (spike subcommand), data/ (gitignored).
  - Verify: numbers printed and recorded in the plan. Stop if the tag match rate is below 80%.
- [x] **T1 (P1, human: ~3h / CC: ~20min)** (done 2026-12-14, uncommitted; 142/142 tests): ranges — add `TRAINING_RATING_RANGE`/`REASONING_RATING_RANGE`; migration 0013 relaxes 3 checks, adds tags and `strategy`/`reason`, nulls `refreshed_at`.
  - Surfaced by: D33, R9, R10.
  - Files: shared/ratings.ts, server/db/schema.ts, migrations/0013_*, shared/training.ts, server/codeforces/*, server/training/service.ts, server/training/lookahead.ts.
  - Verify: `npm run check && npm test`.
- [x] **T2 (P1, human: ~2h / CC: ~10min)**: client range text and band tiles.
  - Surfaced by: Q1–Q3.
  - Files: client/src/pages/training-settings.tsx, todays-training.tsx, progress-history.tsx.
  - Verify: tests/ui.test.ts; browser check at 375 px.
- [x] **T3 (P1, human: ~1d / CC: ~30min)**: `skill-model.ts` with fitStudent/predict/explain.
  - Surfaced by: R8, R11.
  - Files: server/training/skill-model.ts, tests/skill-model.test.ts.
  - Verify: `node --test tests/skill-model.test.ts`.
- [x] **T4 (P1, human: ~1d / CC: ~30min)**: `script/skill.ts` fit and eval, streaming.
  - Surfaced by: R5, R6, P2.
  - Files: script/skill.ts, package.json script, .gitignore data/, tests/skill-script.test.ts.
  - Verify: fixture test. The real run waits for the user's approval of the dataset download.
- [x] **T5 (P1, human: ~4h / CC: ~20min)**: planner rank seam, stretch ranker, fallback ladder and `RECOMMENDER` flag.
  - Surfaced by: R10, R12, A2, Q4, Q5.
  - Files: server/training/planner.ts, server/training/service.ts, server/config.ts, tests/training.test.ts.
  - Verify: `npm test`.
- [x] **T6 (P1, human: ~1h / CC: ~10min)**: Today's training shows the reason; club routes don't.
  - Surfaced by: R7.
  - Files: client/src/components/training-assignment.tsx, tests/security.test.ts.
  - Verify: tests plus a browser check.
- [x] **T7 (P1, human: ~2h / CC: ~15min)**: run fit and eval on the real dataset and commit `skill-priors.json` and `docs/SKILL_MODEL_EVAL.md`.
  - Surfaced by: R5, R6.
  - Files: those two.
  - Verify: the report shows the skill model beating rating-only Elo on log loss and AUC. If it doesn't, the flag stays `rules` and the result is reported.

Approval readiness: PASS
- Checked: D33 (structure), R5 (D34 answer), R6–R9, R10 (reopened), R11 (reopened), R12–R17, A2, Q1–Q5 and P2. All except D33 and R5 are authorized auto-decisions under the user's 2026-12-14 instruction "continue without asking me anything".
- Regression contract: rules mode unchanged, with the existing training tests green (Test review, CRITICAL).
- The dataset download is not pre-approved: T0 asks for it.

### C2 Completion summary
- Step 0: Scope Challenge: scope accepted as-is (smaller arrangement, D33).
- Reality rows: 7/7 tier-1 rows emitted; 0 unverified premises.
- Architecture Review: 3 issues found.
- Code Quality Review: 5 issues found.
- Test Review: diagram produced, 18 gaps identified.
- Performance Review: 2 issues found.
- NOT in scope: written.
- What already exists: written.
- TODOS.md updates: 0 items proposed (all follow-ups live in C5 and T0).
- Failure modes: 0 critical gaps flagged.
- Unresolved decisions: 0 in this review.
- Outside voice: codex unavailable (pinned model); Claude Plan subagent completed, 12 findings, all accepted.
- Parallelization: 2 lanes after T0, 2 parallel / 1 sequential.
- Lake Score: 1/1 (D34 picked the complete option; the auto-decisions are not scored).

## C3 eng review (2026-12-14)

Target: Phase C3 of this plan (problem sheets from Excel), checked against the code at 74cd997 and the demo in `my-code-sheet/` (commit db1f5c9). The C3 plan text above is unchanged; approved amendments are recorded in the ledger below.

### C3 scope record
- **Feature answers:** no cuts proposed. Every C3 bullet is needed for its "Done when" line.
- **Structure:** smaller arrangement (D36, answered 2026-12-14).
- **Accepted scope:**
  - **Server:** one new module, `server/sheets/service.ts` plus `server/sheets/controller.ts`. It holds sheets, items and the consistency query, and uses `server/clubs/access.ts` for club sharing.
  - **Client:** `client/src/lib/sheets.ts`, `pages/sheets.tsx` (list and upload) and `pages/sheet.tsx` (items, progress, consistency).
  - About 14 files.
- **Pending remedies:** R18–R21.
- **Scope Challenge result:** scope accepted as-is.

### C3 Scope Challenge findings
1. **F8** [CRITICAL] (confidence: 9/10) `my-code-sheet/server/controllers/sheets.controller.ts:130`.
   - The demo parses uploads on the server: `const workbook = xlsx.read(req.file.buffer, { type: "buffer" });`
   - It uses npm `xlsx@^0.18.5` (`my-code-sheet/package.json:79`), a version with published prototype-pollution and ReDoS advisories. Fixed releases ship only from the SheetJS CDN.
   - The trainer has no spreadsheet parser today (`package.json` has none).
2. **F9** [CRITICAL] (confidence: 9/10) The demo has no ownership check on sheets and no row limits.
   - `sheets.controller.ts:23`: `const sheet = await sheetService.getSheet(sheetId);`, with no user filter, so any account reads any sheet.
   - Links pass with only `link.startsWith('http')` (`:139`). Title and notes have no length cap, and the row count has no cap.
3. **F10** [CRITICAL] (confidence: 8/10) Sheet sharing meets the C1 privacy promise.
   - The C1 join consent text lists only "Codeforces rating, rating history and recent submissions" (`client/src/pages/clubs.tsx:38`).
   - Manual check-offs on non-Codeforces links are new student data, so showing their progress to mentors needs a privacy rule.
4. **F11** [INFORMATIONAL] (confidence: 8/10) The plan doesn't define consistency.
   - It says "streak, problems per week, calendar heatmap" (C3 Progress bullet) but not which events count, which day boundary applies, or how many weeks are shown.
5. **F12** [INFORMATIONAL] (confidence: 8/10) Codeforces link matching isn't specified.
   - Links come in several forms: `/problemset/problem/1850/C`, `/contest/1850/problem/C`, mirrors and gym.
   - `parseProblemRef` in `shared/clubs.ts` already parses one problem reference for C1 assignments. It can be reused.

### C3 reality rows
| Premise | Claim | Receipt | Verdict |
|---|---|---|---|
| P1 | Demo parses xlsx on the server with npm xlsx 0.18.5 | my-code-sheet/server/controllers/sheets.controller.ts:130; my-code-sheet/package.json:79 | true |
| P2 | Demo has no sheet ownership check | my-code-sheet/server/controllers/sheets.controller.ts:23 | true |
| P3 | A "done from an accepted submission" query already exists | cf-reasoning-trainer/server/clubs/service.ts:182 | true |
| P4 | Club role checks live in one guard | cf-reasoning-trainer/server/clubs/access.ts:31 | true |
| P5 | The join consent text omits sheets | cf-reasoning-trainer/client/src/pages/clubs.tsx:38 | true |
unverified=0

- REALITY: premise-table pass 5 premises, 0 unverified cf-reasoning-trainer/server/clubs/access.ts:31
- REALITY: already-done pass no sheet code exists in cf-reasoning-trainer (grep sheet in server/db/schema.ts finds none) cf-reasoning-trainer/server/db/schema.ts:1
- REALITY: surface-check pass the proposed routes live under /api/sheets; existing /api/clubs routes are reused only through access.ts cf-reasoning-trainer/server/clubs/access.ts:31
- REALITY: binding-decisions finding the C1 privacy rule (D23 consent text) must extend to sheet progress (F10) cf-reasoning-trainer/client/src/pages/clubs.tsx:38
- REALITY: numbers pass the file counts (~14 vs ~18) are [estimated] from the proposed module list cf-reasoning-trainer/docs/CLUB_PLATFORM_PLAN.md:54
- REALITY: deferred-asks pass no linked issue; every C3 bullet is kept cf-reasoning-trainer/docs/CLUB_PLATFORM_PLAN.md:54
- REALITY: pr-count pass one PR for C3 (default policy) cf-reasoning-trainer/docs/CLUB_PLATFORM_PLAN.md:29

### C3 decision ledger

#### R18: where the spreadsheet is parsed (F8)
Plan baseline: "an .xlsx or .csv of problem links becomes a sheet (port of the demo)"
Runtime evidence: the demo parses server-side with npm xlsx 0.18.5 (P1).

| Choice | Current | A | B | C |
|---|---|---|---|---|
| R18 parse place | server (demo) | browser parses the file; the server receives JSON rows and validates them | server parses with exceljs and a size-limited multer upload | server accepts CSV only; users save as CSV |
| R18 library | npm xlsx 0.18.5 | SheetJS 0.20.x pinned from the official SheetJS CDN tarball, client bundle only | exceljs plus multer (2 new server deps) | none |

Question D37: Where should an uploaded spreadsheet be read? Options: A) Browser parses (Recommended), B) Server parses (exceljs), C) CSV only.
State: approved
Actual answer: A) Browser parses (user, 2026-12-14).
Accepted scope:
- The page reads .xlsx and .csv with SheetJS 0.20.x, pinned from the official SheetJS CDN tarball (client bundle only). The download is approved at build time.
- The page sends at most 500 rows as JSON, and the server validates every row.
- There is no upload middleware and no server-side binary parsing.
History: none

#### R19: the row contract (F9, F12)
| Choice | Current | A (taken) | B |
|---|---|---|---|
| R19 links | demo: `startsWith('http')` | parsed with URL, http/https only, ≤ 500 chars | same |
| R19 sizes | none | title ≤ 200, note ≤ 500, 1–500 rows per sheet, ≤ 50 sheets per account | 2000 rows, no account cap |
| R19 matching | none | /problemset/problem/N/X, /contest/N/problem/X, plain 1850C, m1–m3 mirrors → cf_problems; gym and unknown links stay manual | same |
| R19 bad rows | demo: silently dropped | skipped and reported by row number, never stored | same |
| R19 access | demo: any account reads any sheet | owner, or a member of a club it is shared with | same |

Question D38: What does the server accept in a sheet row? Options: A) Strict contract (Recommended), B) Looser limits.
State: approved
Actual answer: A) Strict contract (user, 2026-12-14).
Accepted scope: as in column A. The matcher reuses `parseProblemRef` (shared/clubs.ts), extended with mirrors and plain IDs.
History: none

#### R20: sharing and privacy (F10)
Question D39: Who sees a sheet and its progress? Options: A) Club sheets only (Recommended), B) Also assign with a due date.
State: approved
Actual answer: A) Club sheets only (user, 2026-12-14).
Accepted scope:
- Personal sheets are private to their owner.
- An owner or mentor shares a sheet they own with a club. This adds a new access.ts action, `shareSheet`, for owner and mentor.
- Members see a shared sheet read-only and track their own progress.
- Staff see each current student's progress on that sheet only: Codeforces solves plus tick-offs on that sheet.
- The join notice (clubs.tsx) and the 'Who can see my data' page add "progress on club sheets".
- Leaving the club hides the student's progress, as in C1 (D18).
- Assigning a sheet with a due date is not in C3.
History: none

#### R21: consistency definition (F11)
Question D40: What counts toward the consistency view? Options: A) Solves in your time zone (Recommended), B) Any submission counts.
State: approved
Actual answer: A) Solves in your time zone (user, 2026-12-14).
Accepted scope:
- A practice day has at least one distinct problem first-accepted on Codeforces that day, or at least one sheet tick-off.
- Days follow the training goal's time zone, else UTC.
- The streak counts consecutive days ending today or yesterday.
- The view shows the last 12 weeks of problems per week and a 26-week heatmap.
- A repeat AC of the same problem doesn't count twice.
History: none

### C3 1. Architecture review

**Data model** (storage follows the queries):
- **`sheets`:** `id`, `owner_id → users (cascade)`, `title ≤ 120`, `source_name ≤ 200`, `club_id → clubs (on delete set null)`, `shared_by → users`, `created_at`. Indexes on `(owner_id)` and `(club_id)`.
- **`sheet_items`:** `id`, `sheet_id → sheets (cascade)`, `position`, `url ≤ 500`, `title ≤ 200`, `note ≤ 500`, `contest_id`/`problem_index` (nullable; resolved to `cf_problems` when read, OV9). Unique on `(sheet_id, position)`.
- **`sheet_item_checks`:** `item_id → sheet_items (cascade)`, `user_id → users (cascade)`, `checked_at`. Primary key on `(item_id, user_id)`.
- **Progress:** a Codeforces item is done when the viewer's active profile has an OK submission for its `problem_key` (the C1 `doneSql` shape). Any item is also done when the viewer has a check row.

**Flow:**
```
pages/sheets.tsx ─ file input ─▶ SheetJS (browser) ─▶ rows[] (≤500) ─POST /api/sheets─▶ service.create
                                                                         ├─ zod row contract (R19); bad rows → {row, reason}[]
                                                                         ├─ match CF refs → cf_problems.key or manual
                                                                         └─ tx: insert sheet + items (≤50 sheets/account)
GET /api/sheets ──────────▶ own sheets + sheets shared with my clubs (sharer still staff)
GET /api/sheets/:id ──────▶ canView(owner | member of club_id while sharer is staff) ─▶ items + my done flags
PUT/DELETE /api/sheets/:id/items/:itemId/check ─▶ canView ─▶ upsert/delete my check
POST /api/sheets/:id/share {clubId|null} ─▶ owner only + requireMembership(clubId,"shareSheet")
GET /api/clubs/:clubId/sheets/:id/progress ─▶ requireMembership(seeStudents) ─▶ per current student: done/total
GET /api/sheets/consistency ─▶ my practice days in my goal's time zone ─▶ streak, 12 weekly counts, 26-week heatmap
```

**Findings:**
- **A3** [INFORMATIONAL] (confidence: 8/10) A shared sheet must stop being visible when the sharer is no longer owner or mentor of that club. The membership rows live in `server/clubs/service.ts` (removeMember/changeRole).
  - Approved (auto, follows D39): visibility is computed in SQL ("sharer is still owner or mentor of club_id"). Nothing is written on leave or demotion.
- **A4** [INFORMATIONAL] (confidence: 8/10) `access.ts` gains one action, `shareSheet: ["owner","mentor"]`. The sheet routes check club access only through `requireMembership`, so `access.ts` stays the single guard (D9).

**Two shapes:**
- **Picked:** a sheets module with `canView` inside its service.
- **Alternative:** sheets inside `server/clubs`. Rejected, because personal sheets have no club.

**Red flags:**
- Hand-synced lists: the row limits live in `shared/sheets.ts`, used by client and server.
- Duplicate logic: the problem-reference parser is shared with C1, never copied.

### C3 2. Code quality review
- **Q6** [INFORMATIONAL] (confidence: 8/10) `parseProblemRef` in `shared/clubs.ts` handles one form today. Superseded by OV2: a strict host-checked parser in `shared/sheets.ts`. The C1 parser keeps its narrower job, single assignment input.
- **Q7** [INFORMATIONAL] (confidence: 7/10) UI follows DESIGN.md:
  - sheet progress is a mono `done/total` with a 2px ink bar;
  - the heatmap uses ink-outlined squares filled with green intensity;
  - no colour without a label.

### C3 3. Test review
```
CODE PATHS                                            USER FLOWS
[+] shared/sheets.ts rowContract + parseProblemRef     [+] Upload .xlsx / .csv
  ├── [GAP] each CF link form → key; gym/unknown → manual ├── [GAP] fixture xlsx parsed in a browser test of the parser module
  ├── [GAP] javascript:, data:, ftp:, 501-char URL rejected├── [GAP] malformed rows reported by row number, good rows kept
  └── [GAP] 0 rows / 501 rows rejected                   └── [GAP] 51st sheet refused
[+] server/sheets/service                              [+] Share with club
  ├── [GAP] canView: owner yes, stranger 404, member yes  ├── [GAP] student sees shared sheet; staff sees per-student progress
  ├── [GAP] sharer demoted or removed → hidden            └── [GAP] student leaves → progress hidden from staff
  ├── [GAP] done from OK submission, else check row      [+] Consistency
  ├── [GAP] check toggles idempotent                     ├── [GAP] 23:30 IST solve counts for that IST day, not UTC
  └── [GAP] share requires owner + staff role (403/404)   ├── [GAP] repeat AC same problem counts once
[+] privacy copy                                          └── [GAP] streak ends today or yesterday, breaks on a gap
  └── [GAP] join notice + sharing page mention club sheets (ui test)
COVERAGE: 0/17 paths tested | GAPS: 17 (0 E2E, 0 eval)
```
- **Planned tests:**
  - `tests/sheets.test.ts`: service and routes against a real disposable Postgres, including the privacy cases.
  - `tests/sheet-rows.test.ts`: pure row contract and link matcher.
  - Fixture `.xlsx` and `.csv` files under `tests/fixtures/sheets/`, parsed by the same client parser module in a Node test (SheetJS runs in Node).
  - The `tests/ui.test.ts` text assertions extend to the new consent copy.
- **Regression (CRITICAL):** the C1 club tests stay green. The new access action must not widen any existing action.

### C3 4. Performance review
- **P3** [INFORMATIONAL] (confidence: 6/10, scale estimated) The staff progress view is computed per sheet: up to 500 items × 200 students. That is one grouped query with an `exists` on submissions, which needs the existing `(profile_id, problem_key)` access path. Add an index on `user_cf_submissions(problem_key)` only if `EXPLAIN` shows a sequential scan.
- **P4** [INFORMATIONAL] (confidence: 7/10) Consistency covers one user's OK submissions (thousands of rows), once per page view. Acceptable.

### C3 build notes (2026-12-19)
T8–T12 are built, but not committed. All 170 tests pass, and the pages were browser-checked at desktop and 375 px against a throwaway database.

- **SheetJS 0.20.3:** installed from the official CDN tarball with the user's approval. The lockfile holds its integrity hash, and it builds as a separate lazily loaded chunk (`xlsx-*.js`, 500 KB, 163 KB gzip).
- **Fixtures:** the `.xlsx` fixtures, including hyperlinked titles and malformed rows, are generated inside `tests/sheet-rows.test.ts` with SheetJS rather than committed as binaries. They exercise the same `workbookToRows` the page uses.
- **Gate edits (disclosed):**
  - `tests/ui.test.ts`: 6 → 7 nav routes, and `/sheets` removed from the removed-paths list.
  - `tests/security.test.ts`: `/api/sheets` moved from "removed, 404" to "requires sign-in"; migration count 14 → 15.
- **Found in the browser check and fixed:**
  - "Skipped 1 rows" wording.
  - Non-owners saw the item list squeezed into the owner's two-column layout.
  - Staff saw their own meaningless 0/5 bar on the club Sheets tab.
  - `/sheets` overflowed to 457 px at a 375 px viewport, because the heatmap widened its grid item; fixed with `min-w-0`.

### C3 NOT in scope
- Assigning a sheet with a due date (D39 option B): later, through C1's planned `sheet_id`.
- Editing items after upload: re-upload replaces the sheet.
- Exporting sheets.
- Non-Codeforces auto-judging (LeetCode and others stay manual).

### C3 What already exists
- `access.ts` (guard), `doneSql` (solved from submissions), `parseProblemRef` (one link form), `cf_problems` (catalog).
- The demo's column-name heuristics ("Problem Link", "Link", "URL", "Title", "Notes") are ported into the client parser.

### C3 Failure modes
| Path | Failure | Covered by | User sees |
|---|---|---|---|
| upload | crafted .xlsx | parsed in the uploader's browser only | the page's own error, nothing sent |
| upload | all rows bad | 400 with the row list | "No valid problems; row 3: not a link…" |
| share | sharer demoted | SQL visibility rule | the sheet disappears for members |
| consistency | no goal time zone | falls back to UTC | days in UTC, labelled |
No critical gaps.

### C3 Implementation Tasks
- [x] **T8 (P1, human: ~3h / CC: ~20min)**: migration 0014 (sheets, sheet_items, sheet_item_checks), `shared/sheets.ts` row contract, `parseProblemRef` extension.
  - Files: server/db/schema.ts, migrations, shared/sheets.ts, shared/clubs.ts, tests/sheet-rows.test.ts.
- [x] **T9 (P1, human: ~1d / CC: ~40min)**: `server/sheets` service and controller covering create, list, view, check, share, staff progress and consistency; plus the `access.ts` `shareSheet` action.
  - Files: server/sheets/*, server/clubs/access.ts, server/routes/index.ts, server/app.ts, tests/sheets.test.ts.
- [x] **T10 (P1, human: ~3h / CC: ~20min)**: the client SheetJS parser (download approved at build time), fixtures and the parser test.
  - Files: package.json, client/src/lib/sheets.ts, tests/fixtures/sheets/*.
- [x] **T11 (P1, human: ~1d / CC: ~40min)**: pages for the sheets list with upload, a sheet with progress, the consistency view and the club share/progress tab, per DESIGN.md; nav entry; consent copy.
  - Files: client/src/pages/sheets.tsx, sheet.tsx, club.tsx, clubs.tsx, lib/navigation.ts, App.tsx, tests/ui.test.ts.
- [x] **T12 (P1, human: ~2h / CC: ~15min)**: browser check at desktop and 375 px on a throwaway database.

### C3 Outside voice (native fallback, 2026-12-14)
Codex was skipped because of a known pin to an unavailable model. A Claude Plan subagent completed in about 93 s, with VERDICT: FINDINGS (14 findings). Items 1 and 2 were verified in code: `server/app.ts:52` has `express.json({ limit: "16kb" ...})`, and `shared/clubs.ts:35` matches `gym`.

| # | Sev | Finding | Disposition |
|---|---|---|---|
| OV1 | Critical | The 16 KB global JSON limit rejects sheet uploads | Required work for D37/D38: the sheets create route gets its own `express.json({ limit: "1mb" })`, mounted before the global parser. Tests: a body at the limit is accepted, one over it gets 413. |
| OV2 | High | `parseProblemRef` accepts gym links and any URL containing `codeforces.com/` | Required work for D38: a separate strict parser checks the URL host (`codeforces.com`, `www.`, `m1`–`m3.`) and the path. Gym is negative-tested. The C1 parser is left as is. |
| OV3 | High | Excel cells often hold a title with the link stored as a hyperlink | Required work for D37: the client reads the cell hyperlink when the text isn't a URL. A hyperlinked .xlsx fixture is added. |
| OV4 | High | Consistency includes private activity | Decided by D41: only the student sees it. |
| OV5 | High | A sheet stays shared after the sharer is demoted or leaves | Already A3: visibility checks at read time that the sharer is still staff; `shareSheet` is in the MATRIX. The share rows clear on club or sheet delete (on delete set null / cascade). |
| OV6 | Medium | Editing rules undefined | Decided by D42: rename only; items are fixed; deleting warns that tick-offs go. |
| OV7 | Medium | "Today" and time zone details | Required work for D40: today is computed in the student's time zone, not with `current_date`. Tick-off days use the same conversion, and the UI labels the UTC fallback. |
| OV8 | Medium | Streaks drift with a stale sync | Accepted: the last-sync time shows beside the streak. First-accepted means the earliest OK on that problem in the student's whole history. |
| OV9 | Medium | Matching frozen at upload | Accepted: items store `contest_id`/`index` and resolve to `cf_problems` when read. `problem_key` is not frozen. |
| OV10 | Medium | CF items can't be ticked | Decided by D43: every item can be ticked, as in C1. |
| OV11 | Medium | Parser tests can't run in the browser | Accepted: the parser lives in `shared/sheet-parse.ts`, runs in Node tests with SheetJS as a dependency, and sends each row's original spreadsheet row number. |
| OV12 | Low | SheetJS weight | Accepted: dynamic `import()` on the upload page only. CSV is parsed without SheetJS. The lockfile integrity is checked. |
| OV13 | Low | Mentor progress cost | Accepted: one solved-set query per student, not one per item. |
| OV14 | Low | Duplicates, rate limit, untick, re-tick | Accepted: duplicate links within a sheet are reported and skipped; share/unshare uses the existing createLimiter; unticking removes the day; re-ticking keeps the first `checked_at`. |

#### R22–R24: outside-voice policy choices
- **R22** (OV4, D41): approved by the user (2026-12-14), "Only the student". Consistency is shown only on the student's own Sheets page and served by `/api/sheets/consistency` for the caller only. A test proves no club route returns it.
- **R23** (OV6, D42): approved by the user (2026-12-14), "Rename only". Items are fixed once uploaded. The owner can rename, share or unshare, or delete; the delete confirm says tick-offs are removed.
- **R24** (OV10, D43): approved by the user (2026-12-14), "Yes, like C1". Every item can be ticked, and a CF item is also done automatically from an accepted submission.

Approval readiness: PASS
- Checked: D36 (structure), D37–D43 (R18–R24), A3, A4, Q6, Q7, P3, P4, OV1–OV14.
- Regression contract: the C1 club tests stay green, and the new `shareSheet` action widens no existing action.
- The SheetJS download is approved at build time.

### C3 Completion summary
- Step 0: Scope Challenge: scope accepted as-is (smaller arrangement, D36).
- Reality rows: 7/7 emitted; 0 unverified premises.
- Architecture Review: 2 issues.
- Code Quality Review: 2 issues.
- Test Review: diagram produced, 17 gaps.
- Performance Review: 2 issues.
- NOT in scope: written.
- What already exists: written.
- TODOS.md updates: 0 proposed.
- Failure modes: 0 critical gaps.
- Unresolved decisions: 0.
- Outside voice: codex unavailable; Claude Plan subagent completed, 14 findings, all resolved.
- Parallelization: sequential (T8 → T9 → T10/T11 → T12).
- Lake Score: 8/8.

## GSTACK REVIEW REPORT

| Review | Trigger | Why | Runs | Status | Findings |
|--------|---------|-----|------|--------|----------|
| CEO Review | `/plan-ceo-review` | Scope & strategy | 0 | — | — |
| Outside Review | codex via `/plan-eng-review` and `/plan-design-review` (native fallbacks) | Independent 2nd opinion | 9 | unavailable (Claude subagent fallbacks completed) | U1 design: 19 findings, all adopted or folded into tasks; C3: 14; C2: 12; C1: 22 |
| Eng Review | `/plan-eng-review` | Architecture & tests (required) | 4 | ISSUES OPEN (mapped to approved tasks) | C3: 23 issues, 0 critical gaps |
| Design Review | `/plan-design-review` | UI/UX gaps | 3 | ISSUES OPEN (mapped to U1-T1..T7) | U1: 2/10 → 9/10, 11 decisions (D48–D58) |
| DX Review | `/plan-devex-review` | Developer experience gaps | 1 | earlier run covers the single-player trainer | — |

- **OUTSIDE COVERAGE:** Codex was unavailable (pinned model). A Claude subagent completed the U1 design review with 19 findings. A fallback doesn't count as outside coverage.
- **VERDICT:** no review is CLEAR. U1 has 0 unresolved decisions (D48–D57 from the user; D58 auto-decided on the user's "go as you recommend"). Ready to build.

NO UNRESOLVED DECISIONS
