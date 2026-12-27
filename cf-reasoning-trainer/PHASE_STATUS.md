# Phase Status

## Password reset by email (2026-12-27)

Status: **built and tested; not committed or deployed.** Needs migration 0027 (the deploy applies it) and mail settings in `.env.production` (`deploy/README.md`).

- **Flow:** `/forgot-password` emails the username and a link; `/reset-password` sets the new password. The answer is the same whether or not the address has an account.
- **Links:** single use, 30 minutes, stored only as a SHA-256. The secret is after `#`, so it never reaches server or proxy logs.
- **After a reset:** the account's other links stop working and every session that began earlier is refused (`users.password_changed_at`). The owner gets a "password was changed" email.
- **Limits:** 30 requests per address in 15 minutes, 5 emails per account and 300 for the site per day.
- **Mail:** `server/mail.ts` speaks SMTP over TLS itself, so there is no new package. It sends plain text only.
- **Open:** addresses aren't confirmed at sign-up, so someone who mistyped theirs can't reset, and whoever owns the mistyped address could.

## Launch readiness: speed, limits and a full check (2026-12-27)

Status: **live since 2026-12-27 (PR #35).** No migration. Builds on the per-account limits below.

- **Cause:** production PostgreSQL is in Singapore and the server is in Mumbai, 62 ms per query. Pages made many queries one after another.
- **Caches** (`server/cache.ts`, in this process's memory): sessions and accounts 60 s (sign-out drops them at once), the latest 100 chat messages per club 60 s (dropped on post), leaderboard figures 20 s. Membership is always read fresh. Pool 10 to 30 connections.
- **Fewer calls:** streaks for a whole board use one query. Chat fetches only new messages and slows down when quiet. A blitz or contest check makes one Codeforces call.
- **Statements:** after Codeforces blocks this server, it is not asked again for 15 minutes. The helper is offered at once instead of after about 7 s.
- **Limits:** 600 requests a minute per account, 300 sign-ins and 200 registrations per address in 15 minutes.
- **Page files:** hashed assets cache for a year, images for a day.
- **Server files:** 2 GB swap in `deploy/setup-server.sh` (needs a run on the live server), `Restart=always` and a higher open-file limit in `deploy/cpteam.service`.
- **Load** (`script/load-students.ts 200 2 62`, 200 students opening the club page within 5 s): before, 615 of 1200 requests failed and p95 was 32.5 s; after, 0 failed and p95 was 0.7 s.
- **Browser check** (throwaway database, offline Codeforces stand-in, real sandbox and helper extension): 28 of 28 flows pass for mentor, club lead and student, including 106 page views at 1280 and 375 px.
- **Still one process:** limits, presence and caches live in memory, so a load balancer needs a shared store first.

## C3: Problem sheets from Excel (2026-12-19)

Status: **built and tested; not committed.** Decisions D36–D43 and the eng review are in [docs/CLUB_PLATFORM_PLAN.md](docs/CLUB_PLATFORM_PLAN.md).

- **Upload:** `/sheets` reads an .xlsx/.xls/.ods/.csv in the browser (`shared/sheet-parse.ts`; SheetJS 0.20.3 loaded on demand) and posts at most 500 rows of JSON. That route alone has a 1 MB body limit.
- **Row contract:** `shared/sheets.ts`.
  - http/https links only, with length caps.
  - A host-checked Codeforces matcher; gym and other links stay manual items.
  - Bad rows are reported by row number.
  - At most 50 sheets per account.
- **Server:** `server/sheets/`, with migration 0014 adding `sheets`, `sheet_items` and `sheet_item_checks`. Run `npm run db:migrate`.
- **Privacy:**
  - Personal sheets are private.
  - Owners and mentors share a sheet they own with a club. Members see it while the sharer is still staff.
  - Staff see per-student progress on club sheets only.
  - The consistency view (streak, weekly counts, heatmap in the training time zone) is the student's own.
  - The join notice and the sharing page now mention club sheet progress.

## C2: Skill model and daily recommendations (2026-12-14)

Status: **built and tested.** T0 and T1 are committed as 2ee73b8; T2–T7 are not committed. The plan, decisions D33–D35 and R5–R17 are in [docs/CLUB_PLATFORM_PLAN.md](docs/CLUB_PLATFORM_PLAN.md). The evaluation is in [docs/SKILL_MODEL_EVAL.md](docs/SKILL_MODEL_EVAL.md).

- **Rating ranges:** training uses 800–3500 (`shared/ratings.ts`). The frozen reasoning pipeline keeps 1200–2000, and the lookahead reports `out_of_reasoning_range`.
- **Migration 0013:** adds `cf_problems.tags` and `training_assignments.strategy`/`reason`, widens the training range checks, and resets the catalog refresh so tags backfill. Run `npm run db:migrate`.
- **Model:** `server/training/skill-model.ts` holds attempts, the skill state, calibrated prediction, the stretch ranker and reasons. Priors are in `server/training/skill-priors.json`.
- **Offline:** `npm run skill -- spike|fit|eval`. It needs the dataset zip in `data/denkcf/` (gitignored).
- **Server:** `RECOMMENDER=rules|skill|split` (default `rules`). Skill picks store `strategy` and `reason`. Reasons are shown to the student only; the club routes are tested not to return them.
- **Gate:** passed on both test sets. Most of the gain comes from the per-student residual; tags add a little.

## C1: Clubs, roles and privacy (2026-12-13)

Status: **built and tested; not committed.** This is the first phase of the CP-club platform pivot. Decisions D9–D32 and the eng and design reviews are in [docs/CLUB_PLATFORM_PLAN.md](docs/CLUB_PLATFORM_PLAN.md).

- **Server:** migration `0012_clubs` adds `clubs`, `club_memberships`, `club_invites`, `club_assignments`, `club_assignment_comments` and `club_assignment_reads`.
  - `server/clubs/access.ts` is the only membership and role check. It returns a branded membership only it can create, and enforces the D16 matrix.
  - `server/clubs/service.ts` and `/api/clubs` cover clubs, invites, roles, assignments, threads, the student summary and the share view.
- **Invites:** codes grant the student role only (D10). They are 12 random characters stored as sha256, revocable, optionally expiring, and the join route is rate-limited (D13). A code is shown once (D28).
- **Roles:** the last owner can't leave or be demoted, and the club row is locked during membership changes (D11). The actor's own role is re-read under that lock; a race test found that gap.
- **Privacy:** mentors read student data only through `/api/clubs` (D12, D14). Other members appear only as id, username and name (D15). Existing notes, training and debrief routes are unchanged and still owner-only.
- **Assignments:** Codeforces problems only. Status is done when the student ticks it or when an accepted submission is imported (computed at read time, D17). Mentors can assign to one student or to all students (D30).
- **Removal:** hides a member's assignments and comments until they rejoin. Deleting a club cascades all club rows (D18).
- **Limits:** 5 owned clubs, 200 members, 10 active codes; club creation is rate-limited (D19).
- **Client:** a Clubs page with join-and-consent (D23), the "Who can see my data" view (D31), and the role-first club page (D20): Students with an inline summary, Assignments with problem lookup and inline threads (D30, D32), and Members and Invite codes for owners (D28, D29).
  - The sidebar says "Shared with N mentors" once a student is in a club (D21).
  - Five shadcn primitives were added, with three pinned Radix packages (D24, D25). Phone layout uses two-line rows and 44px targets (D26, D27).
- **Gate edits:** `tests/ui.test.ts` used to assert the old rule "no /clubs". It now expects six routes and still excludes Kanban and leaderboards. The migration-count pin went 12 → 13.
- **Browser check** (throwaway database): owner, mentor, student and new-member flows all work, including the summary, code reveal, live problem lookup, auto-done, threads, the share view, join consent and the 375px layout. Tap targets were fixed to 44px during the check.
- **Not done:** apply migration 0012 to the local database (`npm run db:migrate` with `npm run db:local` running); there is no DESIGN.md yet (design score 6/10); C2 (the skill-model recommender) is next.

## Review fixes (2026-11-30)

`/review` of PR #2 found the live solution stage and the sandbox check failing in ways the mock-mode tests missed. Fixed with regression tests (`tests/review-fixes.test.ts`, each failed first):
- A refused, wrong-language, empty or malformed solution no longer blocks a live job. Malformed output is retried inside the attempt up to `AI_MAX_ATTEMPTS`; then the job completes with an `official-tests` `inconclusive` row carrying `noProgram: <code>`, and the analysis stays below test-verified.
- The sandbox is proven by starting bwrap and running a binary from `/work`, not by checking that files exist. For judgeable dataset problems this runs before the first paid call. bwrap setup failures at compile or run time are `unavailable`, never a verdict.
- `test_verified` requires the pass to match the current, complete, checker-free test set (`testsHash`); a re-import with new tests re-judges instead of keeping the old pass.
- Debrief decisions are private per account (P1-a, user decision D3). Migration `0010_debrief_decisions` adds `training_debrief_decisions`. The debrief POST must name the analysis id and hash the GET showed (409 when it changed), records only the caller's decision, and never touches the shared concept mapping or tier. Only validation failures are 400. The shared training-ready tier moves only through `npm run reasoning -- training-review <analysis-id> <review.json>`, which calls `reviewTraining`. The UI seeds the form once per analysis version from the user's own choices.
- Each judging run is one systemd user scope (P1-b, user decision D4): `TasksMax=64`, `MemoryMax` = the memory limit + 64 MB tmpfs + 64 MB headroom (compile: 1 GB + 64 MB + 256 MB), no swap. Verified here: a 300-fork program stops at 63, and 8 children × 40 MB are stopped under a 64 MB limit. The probe runs inside the scope, so a machine without a user systemd session is `unavailable` before any paid call.
- The job lease covers the solution and judge stages (P1-c). The claim (job id + attempts) owns the job: the lease is extended before the solution call, before judging and before each official-tests write. A worker that lost its claim stops with `lease_lost` and writes nothing. Completion and failure updates only apply to the current claim. Migration `0011_official_tests_once` adds a partial unique index: one official-tests row per analysis, analysis hash and test set.
- All three P1 items from the review are done. The paid pilot still waits on the provider and budget decisions.
- Checks: `npm run check`, `npm test` 124/124, `npm run verify:files` (204 files). Not committed. Migrations 0010 and 0011 applied to the local database.

## Phase 5A-0: Lookahead, machine-verified tier and debrief (2026-11-28)

Status: **built and tested with mocks; the paid pilot is not run.** It waits on two decisions: the AI provider and the budget cap.

- Solution stage (CEO-2/7/13/15). After a non-fail critique on a `licensed-dataset` analysis, a standard-tier `solution` call (`reference-solution/0.1`) receives only the statement allowlist, the frozen candidate and the time and memory limits, and returns C++17. The program is stored in `reasoning_solutions` (migration 0009), one per analysis hash, and judged by the runner.
  - The result is an `official-tests` row recording the dataset revision, test count, tests hash, analysis hash, solution hash, runner version and per-test verdicts.
  - Typed failures: `solution_malformed` (retryable), `solution_refused`, `solution_wrong_language`, `solution_empty`; a missing sandbox gives `runner_unavailable` (blocked, checked before any paid call).
  - Checker-required problems, problems with incomplete tests and problems whose limits fall outside the runner's range make no solution call.
  - The stored critique is now reused, so a retry never pays for it twice.
- Tiers (CEO-1/8/10). `knowledgeCtes` adds `test_verified`: a licensed-dataset analysis with a complete disposition, not disputed, a non-fail critique and an `official-tests` pass (and no fail) for its exact hash, on the latest analyzable statement. For dataset rows, `training_ready` = `test_verified` plus a passing debrief that is the latest review decision, with active concepts and a primary discovery. Every other kind keeps its Phase 4 formula; the E2 table now covers 108 combinations × 2 modes.
  - `knowledge.search` takes `trust: "test-verified"`, and each tier is labeled explicitly.
  - Backfill treats test-verified problems as done. Its config hash now includes the solution prompt, and estimates count up to five calls.
- Debrief (CEO-5/11, H4). `GET`/`POST /api/training/assignments/:id/debrief`, owner only, after the assignment is completed (solved or given up). It shows the analysis, test evidence, reference program, editorial and tags.
  - Accept writes the concept mapping and `human-training-review` in one transaction. Reject writes `human-training-reject` and drops the analysis back to machine-verified; a later accept restores it.
  - `reviewTraining` delegates dataset analyses to the same rule, and `mapProblemConcept` accepts machine-verified versions.
  - Migration 0009 seeds the 72 `reasoning-taxonomy/0.2` concepts from `docs/REASONING_TAXONOMY.md`.
- Planner bridge (CEO-16). A candidate with a machine-verified analysis gets +15 (it beats the +12 recency bonus). The card says "Has a verified analysis" and carries no analysis content. The training-solved set and the 14-day window are shared helpers in `planner.ts` (M12).
- Lookahead. `selectLookahead` and `npm run lookahead -- --user <id> [--out file]`:
  - It uses the planner's band, a `[band-100, band+199]` window, and an analyzable statement with complete, checker-free official tests.
  - It excludes problems that are solved (on Codeforces or in training), assigned in the last 14 days, or already machine-verified.
  - Order is by distance from band+30, then key, up to 50.
  - It writes a backfill selection file; every live run still needs `validateApproval`.
  - Real data for account 1: band 1200, window 1200–1399, 140 eligible.
- Spoiler lock and isolation (CEO-18, L15). `GET /api/reasoning/problems/:key` returns no dataset analysis at any tier, and the training overview carries no analysis content. An import-graph test allows only the import, the debrief and `evaluation/` to touch `problem_editorials`.
- Checks: `npm run check`, `npm test` 111/111 (new: `tests/runner.test.ts`, `tests/lookahead-verification.test.ts`, extended `tests/reasoning-trust.test.ts`; migration pin 9→10), `npm run verify:files` (199 files). Migration 0009 applied to the local database.
- Not done: the paid pilot (about 10 problems, then the 50-problem window), which needs the provider and budget decisions and an explicit approval. Stale-version display (M13) is not built. The debrief UI has had no browser check. No paid AI. Not committed.

## Phase 5A-R: Official-test runner (2026-11-28)

Status: **done; zero AI cost.**

- `server/reasoning/runner.ts` exports `judge()`. It compiles C++17 with the system `g++` and runs each test inside `bwrap` with every namespace unshared (no network), a read-only `/usr` toolchain bind, no `/home` or `/etc`, and a 64 MB private `/tmp`. The solution directory is writable only during the compile.
- Caps. Compile: 10 s wall clock, 1 GB address space, 1 MB of diagnostics. Run: CPU 2x the time limit, address space and stack set to the memory limit, wall clock 3x the time limit, 16 MB of stdout. The wall clock and the stdout cap are enforced by the runner and kill the whole process group.
- Verdicts: accepted, wrong_answer, time_limit, memory_limit, runtime_error, output_limit, compile_error. Judging stops at the first failing test. Output matches exactly after trimming trailing whitespace on each line and trailing blank lines. Results carry the runner version and the source and tests hashes. Without `bwrap`, `g++` or `prlimit` (or off Linux) the result is `unavailable`.
- A fresh 0700 scratch directory is used per judgment and removed in `finally`; a test proves the cleanup also happens when judging throws.
- `tests/runner.test.ts` uses committed fixtures in `tests/fixtures/runner/`: accepted, wrong answer, busy loop, sleep forever, 512 MB allocation, abort, 16 MB+ output, a network attempt, filesystem writes, `#include "/etc/passwd"`, `#include "/dev/stdin"` and a template bomb. Every one gets its expected verdict, and compile diagnostics contain no host file content.

## Phase 4.5: Dataset import (2026-11-28)

Status: **import and analyzable trust rule done; the runner (5A-R) is next.** Design: `~/.gstack/projects/p1ll3chan-my-code-sheet/p1ll3chan-main-design-20261128-000656.md`.

- Coverage probe (E1/E4) at revision fbe3f6e9: 71 usable problems in the user's 1200 band, below the 100 threshold. Official tests are tiny (median largest test 39 bytes). Per the user's decision, generated tests will be fetched per contest for lookahead problems.
- Added migration `0007_dataset_import` (`dataset_problems`, `problem_test_sets`, quarantined `problem_editorials`, `dataset_import_runs`). Added `licensed-dataset` to `statementRegistrationSchema` (always shared, never shareable).
- Added `server/reasoning/dataset.ts` (mapping and transactional import), `script/dataset-import.ts` (`npm run dataset:import`, with `--help`) and `script/dataset-to-jsonl.py` (a one-off converter run through uv).
- Real import: 10,024 rows read; 3,884 statements, 557 official test sets, 759 checker-required, 108 skipped (72 incomplete, 36 without examples). Band 1200 usable: 68.
- Fixed during this phase: the CLI dropped the first ~30 rows because readline emitted lines before iteration began. There is now a regression test.
- Pre-landing review fixes: the import skips problems with an operator-approved or fixture statement (`other_source_present`), since `service.ts` treats the newest shared statement as current. Failure output carries only the SQLSTATE and constraint, never query parameters. Rows with NUL, malformed JSON or a revoked statement are skipped by reason; malformed or zero-byte suites get no test set; out-of-range limits are stored as null. A failed first row no longer blocks a later alias row, and one row imports every catalog problem it maps to. The converter writes atomically, drops tests over 8 MB and writes a manifest that the import checks. `registerStatement` refuses `licensed-dataset`. Migration `0008_dataset_current_sets` adds `problem_test_sets.is_current` (at most one current set per problem) and an indexed `dataset_problems.statement_id`, and backfills both for rows imported under 0007.
- Second review pass: rows are type-checked with zod and checked for NUL or unpaired surrogates, so a bad row is skipped rather than aborting the run. The manifest sha256 is verified. Revocation is per problem, and any skip retires the problem's current test set and statement link. The import and `registerStatement` share an advisory lock. The converter sizes tests in Arrow before copying them (largest real file: 1.47 GB peak RSS) and counts oversize drops as `testsOversize`. There are new CLI-exit, converter and backfill tests.
- Checks on Linux: `npm run check`, `npm test` 85/85 (10 dataset tests; the migration-count pin moved 7→9), `npm run verify:files`.
- To re-run the real import with these fixes: rerun the converter (it now takes the revision and writes the manifest), then `npm run dataset:import`. The local database picks up migration 0008 on the next `npm run db:migrate`.
- Trust rule (2026-11-28). The E2 characterization table (`tests/reasoning-trust.test.ts`) was written first and passed on the old code. It covers 54 combinations of source kind, sharing/revocation, job mode and evidence level, in both retrieval modes. `knowledgeCtes` now accepts `licensed-dataset`, and `permitted` is the analyzable rule: processing allowed, not revoked, and shareable unless the source is `licensed-dataset`. Operator-approved and fixture rows behave exactly as before. Proof review and training readiness still require a shareable statement, matching `reviewProof`. `enqueue` and `runOne` in `service.ts` use the same rule, and live mode accepts `operator-approved` or `licensed-dataset`. Coverage adds dataset-matched, dataset-statement, complete-tests (no checker) and checker-required counts, plus a tests column per rating. A second test proves a dataset statement is planned, queued and run (live mode, mock adapter, no network); editorial and tags never reach the model; no reasoning endpoint returns its text; and revocation removes it from coverage, planning, queueing and current versions.
- Real local data after the change: 3,900 of 4,465 eligible problems are analyzable (all from the dataset), 558 have complete, judgeable official tests, and 763 need a checker. Rating 1200: 408 statements, 68 with tests.
- Checks: `npm run check`, `npm test` 87/87, `npm run verify:files` (178 files).
- Not done (next phases): the `test-verified` tier, which needs official-test evidence from the runner; the on-demand generated-test fetch; the runner (5A-R); the lookahead (5A-0). Dataset analyses cannot reach any tier yet, so search and recommendations are unchanged. No paid AI. Not committed.

## Final Phase 4 — Consolidation and Phase 5 Handoff

Status: **LEVEL A READY FOR PHASE 5 DEVELOPMENT; LEVEL B PRODUCTION KNOWLEDGE NOT READY.** Date: 2026-10-16 (Asia/Calcutta). Stop here; Phase 5 has not started.

Implemented staged catalog solving before training classification, persisted derivation checkpoints, bounded executable verification and a separate training-review gate. Added indexed Phase 5 retrieval with strict filters and a spoiler-safe DTO, shared retrieval/coverage trust predicates, exact-rating coverage, reviewed concept weights and normalization/cycle checks. Added durable dry-run-first backfill plans/batches, bounded single-runner execution, deduplication/resume, selective strong-tier revisions, global/per-batch cost limits, unknown-usage blocking and explicit paid approval gates. No new dependency or unrelated product redesign.

Important handoff documents: [final report](docs/PHASE4_FINAL_REPORT.md), [exact Phase 5 interfaces](docs/PHASE5_INTEGRATION.md), [backfill operations](docs/BACKFILL_OPERATIONS.md). Important code: `server/reasoning/{knowledge,knowledge-sql,verification,backfill,stages,service,coverage}.ts`, `script/reasoning-backfill.ts`, `tests/reasoning-knowledge.test.ts`, additive `migrations/0006_salty_lizard.sql`, coverage UI, config and existing evaluation metrics. The final report lists all significant changed files.

**Database / real mathematical coverage:** seven migrations applied and reapplied without reset. Preserved 11,457 catalog rows and three evaluation runs/540 cases. Eligible 1200–2000: **4,453**; authorized real statements **0**; generated/complete analyses **0**; proof-reviewed **0**; training-ready **0**. All 4,453 await statements; actual backfill batches **0**, live analysis/evaluation calls **0**. Exact-band catalog counts: 1200=462, 1300=472, 1400=466, 1500=475, 1600=530, 1700=519, 1800=494, 1900=537, 2000=498. The authenticated `/knowledge-coverage` view and coverage API expose these distinct measures and timestamps.

**Evaluation:** preserved R2 mock run has 180 cases, 618 mock calls, $0 and zero real human reviews/accepted cases. New export `.local/phase4-final-quality-report.json` explicitly reports unmeasured false-verification rates as null. Fixture E2E executes one sample plus all 101 legal integers for original identity tasks, with clearly simulated review attestations; these records exist only in disposable test databases and never inflate real coverage. Model correctness, educational benefit and real-corpus quality remain unmeasured.

**Checks actually executed:** `npm run check` passed; `npm test` passed production build and 72 tests before the final safeguard scenarios were added; final focused pipeline/evaluation/knowledge run passed 29 tests; final knowledge/UI run passed 14 tests; final standalone `npm run build` passed; `npm run verify:files` passed 167 distributable files. Migration apply/replay, catalog coverage dry-run and new backfill dry-run passed. Original repository Git status remains clean. Pre-change source hashes show only scoped changes and no source deletions. Earlier development compile errors and one incorrect CLI argument were corrected; no known remaining test failure. The final report records exact commands and limitations.

**External production blockers:** no Codeforces statement-processing/sharing grant, rights-cleared real pilot, confirmed account model/schema compatibility/current prices, approved paid pilot/quality evaluation, qualified real reviews or approved historical budget. Arbitrary-language execution and actual OpenAI Batch transport are not implemented; current execution uses the bounded VM and reviewed harnesses, and the orchestrator uses an inline backend with an asynchronous-compatible interface. Ambiguous paid calls require manual reconciliation. These do not block fixture-backed Phase 5 development, but cannot be represented as production completion.

No paid inference, statement scraping, actual backfill, commit, push, deployment or Phase 5 recommendation code occurred. The local database was shut down cleanly after verification. **READY FOR PHASE 5 DEVELOPMENT**, using the tested stored fixture contracts; await the next authorized phase.

---

## Phase 4B-R2 — Mathematical Reasoning Quality Evaluation

Status: **FRAMEWORK COMPLETE; real mathematical quality evaluation and Phase 4C remain unapproved.** Date: 2026-10-15 (Asia/Calcutta). Stop here.

Implemented a 45-case original benchmark (15 correlated families; five reserved slots for each 1200–2000 band, no invented CF ratings), a reproducible staged solve/classify/verify runner, bounded integer-program execution, sample/edge/seeded differential evidence, four configurable model-comparison arms, retained escalation baselines, blind review exports and immutable mathematical review/audit records. Metrics distinguish algorithms, proofs, insights, educational usefulness, independent-audit precision, costs, retries and latency; disagreements remain unresolved. No evaluation record enters the shared training knowledge base. The existing architecture, APIs and UI remain intact.

Important files: `server/reasoning/evaluation/{benchmark,contracts,prompts,vm,verification,plan,service,metrics,mock}.ts`, `script/reasoning-evaluate.ts`, `server/db/schema.ts`, additive `migrations/0005_mathematical_evaluation.sql` and metadata, `server/reasoning/{model,service}.ts` (per-stage structured schemas and shared spending ledger), `tests/{reasoning-evaluation,reasoning-model,security}.test.ts`, `package.json`, `README.md`, and the five requested documents: [framework](docs/PHASE4B_QUALITY_EVALUATION.md), [rubric](docs/MATHEMATICAL_REVIEW_RUBRIC.md), [benchmark](docs/PILOT_BENCHMARK.md), [cost plan](docs/PILOT_COST_ESTIMATE.md), [Phase 4C gates](docs/PHASE4C_QUALITY_GATES.md). No dependency was added.

Phase 4B-R1 was rechecked directly. All six migrations now apply and reapply on the identity-matched local database without reset. Coverage remains **11,457 cataloged / 4,453 eligible / 305 unrated / 0 authorized real statements / 0 analyses / 0 verified**. All eligible problems await statements. Direct database counts confirm **0 human reviews, 0 live evaluation calls and 0 live analysis calls**. The shared catalog is preserved; no new Codeforces fetch or statement acquisition was needed.

Executed local mock run `ed98eb09-ffc2-4d1a-a663-baac94338336`: **180 cases**, batches 50/50/50/30, **618 mock calls, 0 API tokens, $0**. All four arms have 45 schema-valid responses, three authored packet-removal fixtures with passing bounded tests, and **0 proof-reviewed or accepted results**. The other 42 fixtures intentionally remain uncertain/untested. Reports: `.local/quality-evaluation-report.json` and `.local/quality-review-blind.json`. Earlier partial development runs remain historical and are not counted in this report. Completion of a run means orchestration finished, not successful mathematics.

Checks actually executed: `npm run check` **PASS**; `npm test` **PASS**, including production build and **65 tests, 0 failed**; final `npx tsx --test --test-concurrency=1 tests/reasoning-evaluation.test.ts tests/reasoning-model.test.ts` **PASS, 10 tests** after adding custom-schema and ambiguous-charge assertions; initial focused coverage/evaluation/provider run **PASS, 11 tests**; `npm run verify:files` **PASS, 154 distributable files**; `npm run db:migrate` apply/reapply **PASS**; final `npm run reasoning:plan -- --limit 5` **PASS** with unchanged coverage. Source hashes were compared with the pre-change snapshot (no new-project Git repository); changes are confined to the documented scope. Original repository Git status is clean. Local PostgreSQL was shut down cleanly after verification.

Security/correctness limits: bounded programs have no host execution/network/files, but finite tests do not prove full-scale correctness or prose/program equivalence. References and fixture difficulty have not been independently validated. Review identities are trusted-operator assertions; no public review API exists. Live calls require an exact approved plan, source/model/pricing attestations, account availability checks and both run/global spending caps. Unknown paid usage blocks replay. No real permission grant, model availability/pricing confirmation, qualified human review or paid approval exists. A real CF pilot still needs permitted source selection and a reviewed manifest/input/execution adapter; the CLI currently accepts only original fixture IDs. General C++/Python sandboxing, offline batches and full-catalog backfill are not implemented by this phase.

The framework acceptance criteria are satisfied for mock/original-fixture evaluation, including safe bounded execution of a separately approved original-fixture paid pilot. **Real-model quality, real-Codeforces pilot readiness and Phase 4C quality gates are not satisfied.** No paid inference, unauthorized ingestion, commit, push, deployment or Phase 4C work occurred. Await review and separate authorization.

---

## Phase 4B-R1 — Operational Database, Coverage Reporting and Backfill Readiness

Status: **COMPLETE for technical readiness; paid pilot and Phase 4C remain unapproved.** Date: 2026-10-15 (Asia/Calcutta). Stopped after this readiness work.

The identity-matched local PostgreSQL database was recovered from a stale inactive PID, inspected, migrated additively from `0000` through `0004`, and shut down cleanly. Before migration it had **0 users, 0 private notes and 0 sessions**; no user-data backup or reset was needed. After migration it has all five migration records and the catalog/reasoning tables. An official metadata-only Codeforces sync succeeded after one failed attempt and retry; the last successful sync is **2026-10-15 17:47:09 UTC**. Persisted counts: **11,457** active problemset entries, **4,453** eligible rated 1200–2000, and **305** unrated. No statement was acquired or registered, so all **4,453** eligible problems await a statement and dry-run analysis candidates are **0**. Real completed analyses, documented proof reviews, queued, analyzing, failed and blocked counts are all **0**. The exact definitions and limitations are in [`docs/PHASE4B_READINESS.md`](docs/PHASE4B_READINESS.md).

Reused the official catalog client and transactional upsert in a `catalog:sync` command (`--sync`, `--if-stale`, `--status`). Added an authenticated read-only `/api/reasoning/coverage` endpoint, a separate protected `/knowledge-coverage` screen linked from Reasoning Profile, and a strictly read-only `reasoning:plan` command with stable key-order pagination. Coverage uses mutually exclusive pipeline stages, separately reports complete candidates, and excludes synthetic fixture statements from real source and verification counts. No automatic catalog-wide enqueue, offline model batch path or paid worker was enabled.

Important changed files: `server/reasoning/coverage.ts`, `server/controllers/reasoning.controller.ts`, `server/routes/index.ts`, `server/app.ts`, `script/{catalog-sync,reasoning-plan}.ts`, `client/src/{lib/reasoning.ts,pages/knowledge-coverage.tsx,pages/reasoning-profile.tsx,App.tsx}`, `package.json`, `tests/{reasoning-coverage,codeforces,ui}.test.ts`, `README.md`, and [`docs/PHASE4B_READINESS.md`](docs/PHASE4B_READINESS.md). No new dependency or database migration was added in this phase; the previously reviewed pending migrations were applied locally.

Checks actually executed: `npm run check` **PASS**; `npm test` **PASS** (production build and **58 tests, 0 failed**); `npm run verify:files` **PASS** (136 distributable files); local `db:migrate` initial application and repeat **PASS**, preserving the catalog; local catalog `--status` and dry-run plan **PASS**; original `my-code-sheet` Git status **clean**. Tests cover 1199/1200/2000/2001 and unrated boundaries, duplicate/changed catalog records, exclusive coverage stages, synthetic exclusion, current-statement invalidation, failed/queued states, protected API, plan pagination, existing duplicate-job prevention, and migration replay. The local database has no real statements or analyses. No paid model inference, Codeforces statement scraping, full-corpus backfill, commit, push or deployment occurred.

Remaining blockers: no explicit Codeforces statement processing/storage/sharing grant, no rights-cleared real pilot manifest, no approved or evaluated Phase 4B pilot, and no confirmed account model access/prices. Operator-declared grant metadata is not independent permission evidence. Sample-prediction comparison and model critique do not establish mathematical correctness; execution-based checks and qualified human review are still needed. Large paid backfill, budget-specific batch orchestration, offline provider batch support and reconciliation of ambiguous paid calls remain Phase 4C concerns requiring separate approval. **Do not start the pilot or Phase 4C automatically.**

---

## Phase 4B — AI Problem Analysis Pipeline

Status: **MOCK PIPELINE IMPLEMENTED AND TESTED; paid pilot blocked pending external prerequisites.** Date: 2026-10-15 (Asia/Calcutta). Stopped for evaluation.

The shared Codeforces catalog now has additive, non-destructive persistence for authorized statement versions, deduplicated/leased analysis jobs, immutable candidate versions and discoveries, reviewed concepts and relationships, verification evidence and per-call model usage/cost provenance. The server-side pipeline filters to 1200–2000 inclusive, accepts only operator-registered complete shared statements for global analysis, constructs a strict statement-only prompt without tags/editorials/prior labels, validates versioned structured output, compares explicitly marked exact-token sample predictions, obtains a fresh blind derivation and separate critique for complete candidates, and withholds retrieval until named human proof/bottleneck review. Newer statement versions and revocations invalidate older published retrieval. The authenticated read API exposes only shared proof-reviewed records; private user training/submissions remain owner-scoped. No reasoning UI or automatic worker was added.

OpenAI Responses support uses account model preflight, strict JSON-schema output, server-only credentials, timeouts, prompt/input/output hashes, token accounting and serialized cumulative spend reservation. Defaults are mock, dry-run and zero spend. Live jobs require an explicit approved-key allowlist, approval reference, exact model IDs/prices and positive cap; ambiguous paid calls block automatic replay. The requested `gpt-6.1-sol` and `gpt-6-astra` are configurable examples, **not confirmed available** to this API account. CLI registration/enqueue/run/review and a [36-slot pilot proposal](docs/PHASE4B_PILOT.md) are documented. There was **zero real model API usage** and no Codeforces statement ingestion.

Important files: `server/db/schema.ts`, `migrations/0003_eager_mercury.sql`, `migrations/0004_old_dragon_man.sql` and metadata; `server/reasoning/{statement,structured-output,prompts,model,default-model,service}.ts`; `server/controllers/reasoning.controller.ts`, `server/routes/index.ts`, `server/app.ts`, `server/config.ts`, `script/reasoning.ts`, `.env.example`, `README.md`, `docs/PHASE4B_PILOT.md`, and `tests/{reasoning-model,reasoning-pipeline,security,startup}.test.ts`.

Checks actually executed: `npm run check` **PASS**; `npm test` **PASS** (production build and **56 tests, 0 failed**); `npm run verify:files` **PASS** (129 distributable files); original `my-code-sheet` Git status **clean**. Fixture tests use disposable PostgreSQL and synthetic MIT-licensed statements; they cover rating boundaries, missing/private statements, deduplication, versioning, sample mismatch/contradiction, bounded retries, expired mock lease, spend cap, interrupted paid reservation, authenticated retrieval, model request shape and zero paid usage. An initial full suite exposed an old migration-count assertion; it was updated for five migrations and the final full suite passed. SQL review found no table/column drops or deletes. No commit, push, deployment, background paid job or source scraping occurred.

Open issues: No explicit permission grant exists for Codeforces statement processing/storage/sharing, so no real manifest or paid pilot is ready. The requested model IDs, Responses structured-output support for those exact IDs and current pricing have not been verified with the configured account; no key was supplied or used. The cost document gives a formula pending prices and actual statement lengths. Deterministic verification currently compares model-proposed sample outputs only when exact comparison is authorized; it does **not** execute candidate code, generate edge cases or run differential checks. Critique and sample agreement do not prove correctness, and the manual review gate has not been validated by qualified reviewers on real mathematics. Interrupted live calls require manual billing/result reconciliation before any resume. The operator-provided grant reference is recorded but cannot itself prove legal rights. Earlier live Codeforces, production TLS/grants, dependency and scale findings remain open.

Phase 4B's mock end-to-end and safety-default criteria are satisfied. A small paid real-world pilot **cannot yet be claimed executable or accepted** without the permission grant, real problem list, model/account/pricing checks and explicit approval. Await evaluation; do not start the pilot or next phase automatically.

---

## Phase 4A — Independent Mathematical Reasoning Engine Design

Status: **REVISED DESIGN — requested deliverables complete; pending design review.** Date: 2026-10-15 (Asia/Calcutta). Stopped before worker implementation or inference. After review feedback, the design now treats a predicted student sticking point as a required part of every complete candidate, rather than allowing a detailed solution plus taxonomy labels to suffice.

The design covers the full 1200–2000 range and all 20 requested fingerprint dimensions. It separates precise discoveries, observation/claim dependency graphs, proof obligations, algorithms, three difficulty axes, transferable concepts, progressive hints and uncertainty. A complete analysis must explain a plausible tempting move, why the statement invites it, a concrete failure witness, a diagnostic question and the exact observation that removes the obstacle. This is a predicted bottleneck, not evidence of observed student behavior. A tag-removal human review rejects analyses that collapse to detailed algorithm names. The controlled taxonomy has seven separate facets, stable IDs and reviewed normalization after blind analysis; obstacle labels link to reviewed bottlenecks. A strict statement-only input contract excludes tags, editorials, solutions, previous labels, ratings and private user data. Provenance and verification authority remain outside model output. Pretraining means perfect solution independence cannot be guaranteed.

Verification proposes a frozen blind derivation followed by critique, samples/edge cases/differential checks with authentic scoped artifacts, explicit unsupported results, human proof review, contradiction handling and stale/revoked knowledge exclusion. Bounded tests never establish general proof. The pilot design has 54 slots across all nine rating bands, misleading pairs, positive-transfer pairs, a sealed split, human rubrics and proposed release gates; no actual problem IDs/statements or measured pilot results are claimed.

Important files: `docs/REASONING_TAXONOMY.md`, `docs/ANALYSIS_SPEC.md`, `docs/VERIFICATION_SPEC.md`, `docs/ANALYSIS_EVALUATION.md`, `docs/design/{reasoning-contracts.ts,README.md}`, `docs/prompts/{PRIMARY_ANALYSIS.md,INDEPENDENT_VERIFICATION.md}` and `tests/reasoning-design.test.ts`. `docs/ARCHITECTURE.md` received only a supplement link paragraph; this file and the workspace handoff were updated. No application runtime import of the design contracts exists. The PostgreSQL tables/indexes/migration approach are proposals only.

Checks actually executed with Node 24.21.0 after the revision: `node --import tsx --test tests/reasoning-design.test.ts` **PASS — 11 tests, 0 failed, 0 skipped**; `npm run check` **PASS**; distributable scan (`node script/verify-files.mjs`) **PASS — 114 files**. Synthetic tests check strict input/output fields, required bottleneck-to-observation links, absent sections, graph/reference integrity, progressive hint metadata, provenance scope, and minimum evidence/review references. They do not establish mathematical truth, a student's actual sticking point, authenticated evidence, real source isolation, API security or runner safety. SHA-256 comparison confirms every pre-existing client/server/shared/script/migration/test/package/config/instruction file matches the start-of-phase baseline; reviewed additions are design documents and the new contract test. Original repository Git status is clean. Production build and the full app/database suite were not rerun because runtime, dependencies and migrations are unchanged; prior phase results remain recorded below, not reasserted as new results.

Remaining work requires later authorization: acquire rights-cleared statements with processing/storage/sharing scope, fill the real benchmark manifest, implement cross-record/actor/permission checks and immutable persistence, provide a constrained execution harness, test the provider's output-contract support, and execute an explicitly budgeted pilot. No model, oracle, prompt, predicted bottleneck or mathematical accuracy has been empirically validated in this phase. Actual student sticking points require separately consented/private observation data and review; the schema enforces links, not pedagogical truth. Existing live Codeforces, production TLS/proxy/grants, development dependency and scale findings remain open as documented below. Structural schemas do not enforce the full promotion policy and must not be wired into publication as an authorization substitute.

Phase 4A design acceptance criteria are satisfied; review approval is pending. No paid or other AI API call, bulk ingestion, statement scraping, worker, database migration, new dependency, commit, push, deployment or production job occurred. **Stop for design review; do not begin the next phase automatically.**

---

## Phase 3 — Adaptive Goal and Daily Training Engine

Status: **IMPLEMENTED — deterministic planner and timer acceptance tests pass.** Stopped at Phase 3. Date: 2026-10-14 (Asia/Calcutta).

Training Settings now saves a private target rating (1200–2000), deadline, daily minutes, preferred weekdays, intensity, focus, difficulty progression and IANA time zone. The Dashboard displays observed Codeforces rating separately from a heuristic practice-readiness band, current training milestone, days remaining, assigned/completed work and training-adherence status. The assessment is explicitly not a calibrated rating forecast.

The deterministic planner uses the global rated catalog, official rating, public attempt/acceptance history, recent official contest dates and problem ratings, recorded independent outcomes/speed, familiarity and a 14-day repetition window. It keeps assignments in the current demonstrated band, excludes known solved problems, respects intensity-adjusted daily capacity, orders at most three tasks, and advances a band only after three distinct self-reported independent solves, at least 70% success and adequate recorded speed. No Codeforces tags, statements, editorials or AI inference enter selection. Unfinished work retains observations and assistance flags; at most two older problems are carried into a new day, with excess work postponed rather than scheduled as an unlimited active backlog. Same-day break/recovery/custom availability changes reduce, postpone or restore pending work before adding new tasks. Started or completed work that exceeds a newly reduced capacity is shown as an explicit overrun.

The server-persisted practice timer records active thinking, paused time, first useful observation time and thinking elapsed, implementation time, self-reported outcome and independence, and hint/editorial use. Timer transitions are row-locked and serialized with planning per account. A date rollover closes old running timers without inferring overnight activity; the next plan may carry the prior observations and assistance. Imported Codeforces submissions are never used as thinking-time evidence. The UI provides an ordered daily session and separate training-attempt history.

Important files: `server/training/{planner,timer,service}.ts`, `shared/training.ts`, `server/controllers/training.controller.ts`, `server/db/schema.ts`, additive `migrations/0002_training_engine.sql` and metadata, `client/src/components/training-assignment.tsx`, `client/src/lib/training.ts`, the Dashboard/Today's Training/Progress/Settings pages, and `tests/{training,training-flow}.test.ts`. Existing auth, Codeforces import and notes remain intact. No new dependency was added.

Checks executed with Node 24.21.0 and disposable PostgreSQL: `npm run check` **PASS**; `npm test` **PASS** (production build and 30 tests, 0 failed); `npm run verify:files` **PASS** (105 distributable files); original repository Git status **clean**. Tests cover weekend/rest/time-zone dates, missed days, capacity shrink/recovery, overflowing unfinished work, no eligible/solved/too-difficult candidates, performance-based workload reduction, all 1200–2000 bands, duplicate attempts, pause/resume/observation/implementation, migration replay, account isolation and an authenticated handle-to-goal-to-training fixture flow. No OpenAI/AI API call, source scraping, commit, push, deployment or production job occurred.

Remaining concerns: the Phase 2 live Codeforces end-to-end import is still unverified; Phase 3 tests use official-API fixtures. Timer time reflects explicit user-controlled state, not proof of continuous engagement; an unpaused timer at rollover retains only previously committed durations rather than guessing overnight time. Independence and observations are self-reported. Heuristic band advancement and workload thresholds are transparent but uncalibrated, so they must not be presented as mathematical personalization or a guarantee of rating gain. Very large history aggregation remains in memory and should be measured before production scale. An idle installation has no wall-clock refresh job. Production TLS/proxy, database grants and prior development dependency findings remain open. Authorized statement access, AI reasoning knowledge, problem-style trend analysis, gamification and unattended weekly jobs remain outside this phase.

Await review/approval before any next phase.

---

## Phase 2 — Codeforces Data Integration

Status: **IMPLEMENTED — fixture acceptance checks pass; live upstream access remains unverified.** Stopped at Phase 2. Date: 2026-10-12 (Asia/Calcutta).

The official public Codeforces API client imports one shared problem record per stable contest/problem index, contest metadata and solve counts. Only problems rated **1200–2000 inclusive** are eligible for the training list. Missing ratings are represented as unrated; all public submission history is retained privately even when its problem is unrated or outside that range. No tags, statements, editorials or source code are collected. A persisted PostgreSQL gate spaces upstream requests by 2.2 seconds across app instances; the client retries temporary failures, coalesces/caches catalog requests and uses 1-based submission pages. Catalog refresh is request-driven after seven days and preserves the last good catalog on failure; no unattended production job was started.

Training Settings accepts a public, unverified handle. Initial sync paginates the complete available `user.status` history; later syncs recheck the newest boundary page and perform a full rescan at least weekly. Composite keys deduplicate repeat imports. A failed partial sync retains imported records, reports an error and can be retried. Each account's handle, rating changes and submissions have owner-scoped database queries/API routes. Progress and History displays rated events, participation types, contest-start-to-acceptance timing and pageable public submissions; Dashboard shows actual current/max rating and imported summary. Timing and acceptance are explicitly not presented as thinking time or independent discovery.

Important files: `server/codeforces/{types,client,catalog,profile,analytics}.ts`, `server/controllers/codeforces.controller.ts`, `server/db/schema.ts`, `migrations/0001_codeforces_metadata.sql` and metadata, the three connected client pages plus `client/src/lib/codeforces.ts`, `tests/codeforces.test.ts`, `README.md`. Existing auth/notes architecture remains in place. The migration adds tables and indexes without changing prior records. No original repository file was modified.

Checks executed with Node 24.21.0 and disposable real PostgreSQL: `npm run check` **PASS**; `npm test` **PASS** (production build and 22 tests, 0 failed); `npm run verify:files` **PASS** (94 distributable files); original Git status **clean**. Fixtures cover range boundaries, unrated items, duplicate/repeated submissions, 1001-item pagination, repeat sync, rating changes, failed requests retaining data, contest elapsed time and account isolation. An earlier full-suite run found two stale Phase 1 test assertions; they were updated, and the final full suite passed. No AI API calls, statement scraping, commits, pushes, deployments or production jobs occurred.

Remaining concerns: a live end-to-end Codeforces import was not executed, so current upstream availability and real-handle compatibility need a smoke check in the deployment environment. Public APIs expose only available historical records; Codeforces omissions or rejudges older than the incremental boundary are picked up on the next weekly full rescan. Catalog refresh is request-driven, so an idle installation will refresh when next used, not on a wall-clock schedule. Very large profiles are currently aggregated in memory for dashboard analytics; measure and paginate aggregation before production scale. Production TLS/proxy, DB grants and the Phase 1A development dependency findings remain unverified. The dedicated scheduler, AI reasoning, authorized statements, time tracking and goals are outside this phase.

No next-phase work has started. Await review/approval.

---

## Phase 1B — Single-Player Application UI

Status: **COMPLETE — Phase 1B acceptance criteria satisfied.** Stopped for review; Codeforces integration has not started.

Date: 2026-10-12 (Asia/Calcutta). The five protected areas are Dashboard (`/dashboard`), Today's Training (`/today`), Reasoning Profile (`/reasoning`), Progress and History (`/progress`), and Training Settings (`/settings`). The sidebar and mobile menu expose only these areas. The old spreadsheet, Kanban, club, mentor, leaderboard and contest-hosting paths show the not-found page. No original repository or backend migration file was changed.

### Implemented and important files

- `client/src/App.tsx` uses one authentication gate for all five pages; loading and account-fetch errors have explicit states. The auth page waits for the current account before showing sign-in, and signed-in users return to the dashboard.
- `client/src/components/layout.tsx`, `page-state.tsx` and `lib/navigation.ts` provide reusable page structure, accessible navigation, active-route indication and a mobile menu. The existing cards, buttons, form controls, styles and auth UI are reused.
- `client/src/pages/dashboard.tsx`, `todays-training.tsx`, `reasoning-profile.tsx`, `progress-history.tsx`, `training-settings.tsx`, `not-found.tsx` and `auth-page.tsx` show honest setup/empty states and remove the decorative chart that resembled sample progress. The existing private notes form and its loading/empty/error states moved to Progress and History without changing its API or ownership checks.
- `tests/ui.test.ts` covers primary-route rendering, signed-out private-page behavior, current navigation, empty states and retired paths. `README.md` and this handoff describe the present UI state.

### Checks actually executed

- `npm run check`: **PASS** with Node 24.21.0.
- `npm test`: **PASS — 19 tests passed, 0 failed, 0 skipped**. The pretest production build passed (1,714 client modules, approximately 405 kB JS / 126 kB gzip; 20 kB server bundle). All 16 existing authentication, authorization, migration, config and startup tests passed alongside the 3 new UI route tests.
- Real headless Chrome smoke check against a fresh disposable PostgreSQL database and synthetic account: **PASS**. Confirmed signed-out protected redirect, signed-in `/auth` and `/` redirects, all five visible routes, client-side navigation, retired-route not-found screen, logout and subsequent protected redirect. At a 390 px viewport the mobile menu opened, navigated and closed with no horizontal overflow. Desktop dashboard, mobile settings and desktop sign-in screenshots were inspected.
- `npm run verify:files`: **PASS**, 84 distributable files checked after source changes. Frontend/backend source search found no retired feature navigation/API route. Original repository Git status remained clean. Disposable test databases and local PostgreSQL processes were stopped.

### Remaining findings

- This phase adds UI structure, not Codeforces data integration. Training assignments, reasoning evidence, rating/progress history and editable target/deadline settings are explicitly unavailable; the journal records private notes only and is not labeled as verified progress.
- Phase 1A's documented development dependency advisories and unverified production TLS/proxy/database-grant setup remain open. No new backend API, database migration, AI call, scraping, production job, commit, push or deployment occurred.

### Next action

Await explicit authorization for the next phase. Do not begin Codeforces integration automatically.

---

## Phase 1A — Secure Project Foundation

Status: **COMPLETE — the requested Phase 1A acceptance tests are satisfied**, with the dependency and deployment limitations below. Stopped for review; no later phase has started.

Date: 2026-10-08 (Asia/Calcutta). Project: `G:/CF_Practice_Setup/cf-reasoning-trainer`. Source: `../my-code-sheet`, audited commit `db1f5c9`. Phase 0 was approved; its audit/design documents remain in `docs/` as historical findings and the broader roadmap.

### Implemented and important files

- Independent React/Vite/TypeScript/Express/Drizzle/PostgreSQL application; reused auth forms, layout, styles and UI primitives. `client/src/App.tsx`, pages, `hooks/use-auth.tsx` and `lib/queryClient.ts` provide protected navigation and private cache handling. No UI redesign or excluded product features.
- `server/passport.ts`, security middleware, controllers/services/routes, `server/config.ts` and `shared/contracts.ts`: persistent secure sessions, bounded bcrypt passwords, public response projections, validation, CSRF/origin enforcement, rate limits and owner-scoped private notes CRUD. No original accounts/sessions/data imported.
- `server/db/schema.ts`, `migrations/0000_secure_foundation.sql` and migration metadata: accounts, sessions, private notes and database identity with explicit constraints. Local setup, PostgreSQL management, migration and portable startup/build scripts live in `script/`.
- `package.json`/lockfile, `.nvmrc`, `.env.example`, `.gitignore`, `tests/` and `script/verify-files.mjs`: Node baseline, reproducible installation, placeholder configuration, artifact exclusions and executable checks. Project `AGENTS.md` preserves the supplied policy.
- `LICENSE`, `NOTICE.md`, `docs/REUSE_MANIFEST.json`: original MIT license/attribution and 21-file provenance. Nineteen copied files are byte-identical; only authentication page and layout were adapted. `README.md` explains setup/commands/migrations; `docs/PHASE1A_SECURITY.md` records repairs and unresolved findings.

### Checks actually executed

Windows, Node 24.21.0, npm 11.6.2 and real PostgreSQL 17.10. Commands used that Node runtime on PATH.

| Check | Result |
| --- | --- |
| Clean `npm ci --ignore-scripts --no-audit --no-fund` from final lockfile | PASS; 355 packages installed |
| `npm run check` | PASS; TypeScript exit 0 |
| `npm test` (pretest runs `npm run build`) | PASS; production build and **16 tests, 16 passed, 0 failed, 0 skipped**; final test duration 24.3 seconds |
| Production build | PASS; 1,708 client modules, approximately 394 kB client JS / 123 kB gzip and 20 kB server bundle |
| Registration/login/logout and protected routes | PASS in real-database HTTP tests; password hashing/public projection, wrong credentials, tampered cookies, rotation and revocation covered |
| Authorization/private data | PASS; account B cannot list/read/update/delete/reassign account A's notes; anonymous routes, injected fields and private-cache cancellation covered |
| Session/CSRF/security behavior | PASS; persistent sessions across app/store recreation, absolute expiry, CSRF/origin/content-type restrictions, throttling, sanitized errors/logs and production cookie/proxy checks |
| Migrations | PASS; fresh application, repeat without data loss, FK/check constraints, identity mismatch and refusal to adopt an unrelated populated database |
| `npm run setup:local`, including repeat | PASS; independent database initialized/migrated; repeat preserved the existing `.env` hash and stopped PostgreSQL cleanly |
| Independent application startup | PASS; development login page loaded in browser; compiled-server test served client HTML and returned 401 for protected anonymous APIs |
| `npm run verify:files` and ignore-rule check | PASS; distributable artifact/credential-pattern/source-reference scan; environment, local DB, dependencies, output, tests and dumps excluded |
| Source integrity/change review | PASS; original Git working tree/diff clean, 21/21 original manifest hashes unchanged, MIT license unchanged; adapted diffs and new source/SQL/config reviewed |
| Dependency advisory scan | Production: 0 vulnerabilities. Full tree: 8 affected development packages, 5 high / 3 moderate |

One intermediate rerun after the Drizzle security update failed because its wrapped unique-constraint error produced 500 instead of 409. Error handling was repaired; the final complete suite above passed. No failed result is counted as passing.

Generated credentials exist only in ignored local configuration; no original secrets were copied. No Git metadata was copied or initialized, so no files or secrets are tracked in the new project. Pattern scanning is finite, not a guarantee against all future secret additions. Temporary test databases were removed; development/test servers stopped. No commit, push, deployment, AI request, scraping or production job occurred.

### Remaining findings and scope

- Eight development dependency findings remain in the retained Tailwind 3 pattern/selector-processing chain. Drizzle's production advisory was fixed by updating to 0.45.4; `npm audit --omit=dev` is clear. A deliberate Tailwind toolchain upgrade remains open; see `docs/PHASE1A_SECURITY.md`.
- Real production HTTPS/reverse-proxy deployment, restricted runtime database grants and backup restoration remain unverified. Development uses a local owner role and single-process rate limiting. Full browser interaction/visual/accessibility testing was not performed; browser verification was page loading, while auth/privacy assertions are HTTP integration tests.
- Authorized Codeforces statements remain unavailable. Catalog/CF adapters, analysis, scheduling/timing, progress and weekly jobs are outside this narrower Phase 1A authorization. The broader Phase 1 roadmap is not claimed complete.
- No requested Phase 1A implementation requirement remains unfinished. The operational/dependency findings above remain open and must be considered before production use.

### Next action

Await user review and explicit authorization of the next scope. Do not start another phase automatically.

## Phase U1 — Front page and focused dashboard (2026-12-20)

### Implemented and important files
- Public site: `client/src/components/site-layout.tsx`, `client/src/pages/landing.tsx`, `client/src/pages/site-pages.tsx` (About, Contact, Privacy, Terms), `shared/brand.ts`, page meta in `client/index.html`.
- Contact form: `shared/contact.ts`, `server/services/contact.service.ts`, `POST /api/contact` (5 per hour, honeypot), migration `0015_u1_contact`, operator command `npm run contact`.
- Dashboard: `client/src/pages/dashboard.tsx` and the pure rules in `client/src/lib/player.ts` (D51 next action, Codeforces rank colours, a text alternative for the sparkline). `GET /api/training/skill` returns the caller's weakest topics in any recommender mode; `/api/sheets/consistency?tz=` falls back to the browser zone when there is no goal.
- Onboarding and routing: `client/src/pages/welcome.tsx` (3 skippable steps), `/` is the front page, sign-in honours `?next=` (same-site paths only), sign-up goes to `/welcome`, and protected pages redirect to `/auth?next=…`. Short nav labels and the handle in its rank colour in the sidebar.

### Checks actually executed
- `npm test`: 178/178 pass. New: `tests/player.test.ts`, `tests/u1.test.ts`, public-site rendering in `tests/ui.test.ts`.
- Gate edits disclosed: `tests/ui.test.ts` dashboard heading now includes the handle span; `tests/security.test.ts` migration count 15 → 16 and `/api/training/skill` added to the auth-required list.
- `npm run verify:files`: 263 files clean.
- Browser check on a throwaway database: front page, sign-in redirect via `?next=`, dashboard at about 1000 px and 375 px (no horizontal scroll), `/welcome`.

### Remaining findings and scope
- Not committed. Migration 0015 is not applied to the local database.
- The proof link on the front page points at `docs/SKILL_MODEL_EVAL.md` on main, which exists only after PR #6 merges.

### Next action
U2 practice workspace (problem card, editor with sample-test runs, Markdown notes), after a /plan-eng-review.


## Phases U2-U7 — Workspace, live analysis, club world, sheet gallery, focus and appearance (2026-12-20)

Built from the user's 2026-12-19 feedback, all in one pass ("go strict to this plan"):

- U2 Today's Training is a workspace: problem bar (tags, Read on Codeforces, Submit), C++ editor with autosave, sample tests run in the existing sandboxed runner, Markdown notes (write/preview, template), and a coach that shows verified hints or asks guiding questions one at a time. AI chat stays off until the coach spending budget is approved (D45). Also at /practice/:key, linked from sheets, Blitz and contests.
- U3/U4 Reasoning Profile and Progress use live data: verdict donut, solved-by-difficulty bars, topic meters, rating line with target and a least-squares projection cone ("a trend, not a promise").
- U5 Club world: dark club banner, chat (5 s polling), opt-in consistency leaderboard (active days, streak, topic spread; never rating; per club), Blitz 1v1 races between opted-in members (random untried problem, first Codeforces OK wins, decided after sync), club contests built from Codeforces problems by mentors/owners with ICPC standings, problems hidden before the start.
- U6 Sheets gallery: per-sheet colour, wallpaper and sticker; completion donut; famous-sheet library (Blind 75, NeetCode 150, AtCoder Boot Camp for Beginners 300). Striver's SDE sheet is not included: no machine-readable list could be sourced.
- U7 Settings: focus topics (planner bonus) and a focus-set builder (N unsolved problems in the chosen topics and rating range, as a sheet); appearance (accent colour, background wallpaper) applied app-wide for that user only.

Migration 0016_u2_u7_workspace_world (additive) applied to the local DB. Tests 193/193 (tests/u2.test.ts, tests/u2-units.test.ts); browser-checked desktop and 375px. Not committed.

## Phases S1-S4 — Statements, coach requests, rename and new sheets (2026-12-20)

Not committed. Migration 0017 (additive: cf_statements, cf_images, coach_requests) is applied to the local DB.

- **S1 Codeforces statements.** `server/statements/` has three parts:
  - `parse.ts`, a pure parser;
  - `service.ts`, which handles fetch, retry, caching and the image proxy;
  - `controller.ts`, with `GET /api/problems/:contestId/:index` and `GET /api/cf-image?src=`, both behind sign-in.

  On the client, `ProblemStatement` (DOMPurify, then mount, then KaTeX) sits in a resizable split with the editor on desktop and in tabs on phones. Non-truncated samples fill the runner.
  - Selector map:
    - problem root: `div.problemindexholder[problemindex]`, falling back to `.problem-statement`;
    - legend: the first unclassed child div;
    - `:scope > .input-specification`, `:scope > .output-specification`, `:scope > .note`;
    - samples: `.sample-test .input pre` and `.sample-test .output pre`, with `test-example-line` divs joined by `\n`, `<br>` turned into `\n`, CRLF normalised, and one leading and one trailing newline stripped.
  - Math: `$$$$$$` (display) is matched before `$$$` (inline). Older `<i>` markup gets no math pass.
  - Fetching: contest page first (warms every problem in the contest), then the problemset page. Requests go through the shared Postgres request gate (2.2 s apart), with 3 tries, backoff and jitter, and a 10 s timeout.
  - Caching: statements are stored permanently. NOT_FOUND is cached for 10 minutes; blocks and network errors are never cached.
  - Error codes: OK, NOT_FOUND 404, BLOCKED 503, UPSTREAM_TIMEOUT 504, UPSTREAM_ERROR 502, PARSE_FAILED 502.
  - **Live retrieval from Node on this machine returns BLOCKED.** Cloudflare answers 403 with `cf-mitigated: challenge` (seen 2026-12-20, logged as `cf_statement_blocked` with cfRay). There is no headless browser, proxy or fingerprinting, so nothing evades it. Parsing and rendering are verified on saved fixtures only.
- **S2 coach requests.** The per-problem nudge coach is removed. A student sends a suggestion or request to their club's coaches (up to 10 open per club, 15 per hour). Coaches see a weekly digest: requests from weeks that have ended, with weeks closing Monday 00:00 UTC. Coaches can reply early. Students see replies in the workspace "Ask your coach" pane and on the club "Ask coach" tab.
  - Notifications: a nav badge on Clubs and a dashboard line.
  - Privacy: requests from former members are hidden, and only owners and mentors can read the inbox.
  - No AI.
- **S3 rename.** The product is now "Let's GO CPTeam" (`shared/brand.ts`). The dashboard has a pixel-art banner (SVG plus stepped CSS animation; holds still under reduced motion) with rotating power quotes.
- **S4 sheets.** These come from public data and are stored in `shared/sheet-data/`:
  - Striver A2Z (414, Codolio);
  - Striver SDE (117, LeetCode list);
  - AtCoder Typical 90 (90);
  - AOJ PCK preliminaries (252) and finals (314), as "The Unknown Sheet".

  Not added:
  - TLE CP-31 (its list is only served to signed-in users);
  - AtCoder NoviSteps workbooks (redirects to /login).
- Checks: tsc clean; 214/214 tests; verify:files clean (307 files); build OK. Browser-checked at desktop and 375 px on a throwaway server with fixture statements seeded into its disposable DB.

## C5 (first slice) — Mentor home and collapsible sidebar (2026-12-20)

Not committed. No migration.

- **Mentor home.** Owners and mentors get a "club today" panel at the top of the dashboard, from `GET /api/clubs/:clubId/overview?tz=`. It is staff only (`seeStudents`), uses the viewer's time zone, and refreshes every 5 minutes.
  - **Totals:** practised today, problems solved today, idle 3+ days, overdue assignments, requests waiting.
  - **"Needs a look today":** no practice for 3+ days, overdue work, rating down 40+ in 30 days, waiting requests, no handle.
  - **Per-student row:** today's activity, last 7 days, rating with 30-day change, assignments, last active.
  - A mentor without a Codeforces handle no longer sees the "connect your handle" prompt first.
- **Privacy.** The panel uses only what the sharing page lists as shared with mentors:
  - Codeforces submissions and rating;
  - club assignments;
  - coach requests;
  - ticks on sheets shared with that club.

  It never reads the private practice streak (D41/R22, which counts personal sheets) or the daily plan (R7). A test proves a personal-sheet tick does not count and that no streak or plan fields are returned.
- **Sidebar.** On desktop, a ☰ button folds the sidebar into an icon rail. The choice is remembered per browser; phones are unaffected.
- **Checks:** 219/219 tests (5 new); tsc clean. Browser-checked with a demo club (1 mentor, 5 students, seeded history on real catalog problems) at desktop and 375 px.
- **Still open from C5:** per-student skill tags and sheet progress views, which need the R7 consent decision first.

## C6 — Mentor resource recommendations with optional AI ranking (2026-12-23)

Not committed. Migration `0018_c6_resource_recommendations` adds `ai_spend` and `resource_recommendations`.

- **Catalog:** `shared/resources.ts`, version `2026-12-23.1`, with 35 free or paid entries tagged by Codeforces topic and level (beginner below 1200, intermediate below 1900, advanced above). Every URL returned 200 on 2026-12-23. Camps were left out because they couldn't be verified.
- **Rule picks (free, always on):** `GET /api/clubs/:clubId/resources?student=`, staff only (`seeStudents`). A student must still be in the club, otherwise 404.
  - Focus topics come from Codeforces submissions in the last 180 days. Lowest solve rate goes first (3+ problems tried, under 65% solved); core topics for the level that were never tried fill the rest.
  - The panel shows the top catalog picks, Codeforces practice links one band above the rating, and upcoming contests (`cf_contests`, phase BEFORE, filtered by division).
  - The private skill model, daily plan and streak are never read.
- **AI ranking (optional, gated):** `POST /api/clubs/:clubId/resources/rank` sends the rule candidates to OpenRouter, model `anthropic/claude-haiku-5.5` for both student and club views.
  - The model sees only anonymous numbers and candidate ids (no names, handles or club name; a test checks this).
  - Ids not among the candidates are dropped. An answer that cites nothing valid is discarded.
  - **Spend:** a worst-case reservation is made under an advisory lock against `AI_COACH_SPEND_LIMIT_USD` and settled with the cost OpenRouter reports. Unknown outcomes keep their reservation.
  - **Limits:** 40 calls per club per day, 20 per user per hour, and a 7-day cache by inputs hash.
  - It is off unless `AI_COACH_ENABLED=true` with a key, prices and a cap. The UI shows "Rank with AI" only when it is available.
- **Mentor UI:** a Resources panel in the mentor home (`client/src/components/club-resources.tsx`) with a whole-club or per-student selector, an AI summary, and the note "picks come only from the curated catalog".
- **Fixed during live testing:**
  - Haiku 5.5 rejects `temperature`, and with `require_parameters` OpenRouter then returned 404. Temperature was removed.
  - Over-long AI text is now shortened instead of failing validation.
- **Checks:**
  - 230/230 tests (11 new in `tests/resources.test.ts`, with a fake AI and no network); tsc clean; verify:files clean.
  - Browser-checked on a throwaway demo with real OpenRouter calls for the whole club and one student.
  - Total real spend so far is $0.0025 of the $5 cap.
- **Production:** AI stays off until `AI_COACH_*` is set in `.env.production`, and migration 0018 still has to be applied there.

## C7 — Faculty and club-lead workspaces, student profiles (2026-12-23)

Not committed. Migration `0019_c7_account_types_leads` adds `users.account_type`, `club_memberships.is_lead` and `club_invites.role`. It also makes existing owners and mentors faculty accounts. Decisions D59-D64 are in docs/CLUB_PLATFORM_PLAN.md.

- **Sign-in:** separate student (`/auth`) and faculty (`/faculty/auth`) pages, each with its own copy and a link to the other.
  - Signing in on the wrong page gets a 403 that names the right page, and only after the password is verified.
  - Only faculty accounts create clubs. "Start a club" now goes to faculty sign-up.
- **Mentor codes:** owners create student or mentor invite codes. Mentor codes work only for faculty accounts; student codes only for student accounts.
  - Role changes respect the account type: no student can become a mentor; make them club lead instead.
- **Club leads:** staff tick "Club lead" in the Students tab or on the profile. A lead gets a Club activity panel on their dashboard and club page, from `GET /api/clubs/:id/activity`, covering this week's practice days, solves, sheet ticks and finished assignments.
  - A test checks that no rating, handle or submission reaches the lead. Staff-only routes return 403 for leads.
  - The sharing page and join consent describe what leads see.
- **Student profile:** `/clubs/:clubId/students/:userId` shows rating, best rating, assignments, distinct problems solved, rating chart, topic meters (180 days), recent submissions with dates, club-sheet progress and the resources panel for that student. Student names in the mentor home, "Needs a look" and the Students tab link to it.
- **Faculty workspace:** its own sidebar (Clubs today, Manage clubs, Sheets, Settings) and a "Faculty workspace" tag. The home shows each club's overview, or a "Start your first club" prompt.
- **Checks:**
  - 231/231 tests (club tests rewritten for account types and mentor codes; new lead and wrong-page sign-in tests); tsc clean.
  - Browser-checked on a throwaway demo: wrong-page refusal, faculty home, student profile, lead view, and the Students tab with lead toggles.
- **Not done:** the account type is self-declared (no faculty verification). (Faculty opening student pages by URL was fixed on 2026-12-24, see "Faculty and student separation".)
- **Same practice days everywhere (2026-12-23, after the demo):** the mentor home and the lead activity view now count a day the way the student's own page does: a problem solved for the first time, or a tick on a sheet shared with the club. Wrong answers alone and re-solves no longer count. Personal-sheet ticks stay private, so a student can still see more days than their mentor. A test covers this; 232/232 pass.
- **Sign-in sidebar fix (2026-12-23):** after a form sign-in, the tab received its own "session changed" broadcast, reset its cache mid-load and cancelled the sidebar's queries. The sidebar then showed "Private account" and no handle until a reload. Each tab now tags its broadcasts and ignores its own; other tabs still sync. Checked in the browser.
- **Production migrations (2026-12-23):** 0018 and 0019 applied to the Neon production branch after a snapshot (`before-0018-0019-2026-12-23`); 20/20 applied.
- **Automatic deploys (2026-12-23):** `.github/workflows/deploy.yml` runs the type check and tests on each push to main that touches the app, then runs `deploy/deploy.sh` on the server. GitHub holds only the server IP, an SSH key and the host key; `deploy.sh` reuses the server's own `.env.production` when none is local. It skips the deploy until `DEPLOY_HOST` is set. Hosting target: AWS Lightsail (Ubuntu 24.04, 2 GB, Singapore), documented in `deploy/README.md`. Not yet run on GitHub; the server is not created yet.
- **Codeforces blocks statement pages (2026-12-24):** Cloudflare now challenges every server request for a problem page (AWS and home connections alike); the API is unaffected, so sync and the catalog work. Interim fallback (uncommitted): the failed-statement panel and the samples panel explain how to paste samples from Codeforces, and Run samples stays disabled until a sample has text. 232/232 tests pass. Phase C8 (statement capture extension) is planned in docs/CLUB_PLATFORM_PLAN.md; decisions D65–D67 accepted 2026-12-24 (captures private to the capturer, auto-send for workspace-opened tabs, unpacked install for the pilot). Not built yet.
- **C8 statement capture helper (2026-12-24, built, uncommitted):** `extension/` is a Manifest V3 helper (no permissions beyond Codeforces problem pages and this site). On a Codeforces problem page the student opened, it reads only the `.problemindexholder`/`.problem-statement` HTML: automatically for `#cpteam` tabs opened from the workspace (D66), otherwise on a Send button. It relays that HTML to the open workspace tab, which claims it if it shows that problem and uploads it with its own session and CSRF token to `POST /api/problems/:c/:i/capture`. The server re-parses it, requires the URL, index and catalog title to match, and stores it in `cf_statement_captures` (migration 0020; private to the capturer per D65, cascade on user delete, never written to `cf_statements`). `GET /api/problems/:c/:i` order: server cache, the reader's own capture, live fetch; the response carries `source`. `/statement-helper` explains the install (load unpacked, D67), and `GET /api/extension/myicpcteam-helper.zip` serves the helper with this site's origin written into its manifest. Tests: `tests/statement-capture.test.ts`. Checked locally in the browser with the helper's messages simulated. **Not yet verified:** the real extension in Chrome against live Codeforces; that needs a deploy plus loading it unpacked.
- **Renamed to myicpcteam (2026-12-24, user request, uncommitted):** `shared/brand.ts` (every page reads it), the page title, the helper extension's name and texts (zip and folder `myicpcteam-helper`), the README banner (MYICPC / TEAM), and the README, AGENTS.md and DESIGN.md titles. Internal identifiers are unchanged: the `cpteam` server user and service, the `cpteam:` message types, `data-cpteam-extension` and the `#cpteam` marker. The domain `myicpcteam.in` is not set up yet: the user registers it and points `@` and `www` at 13.201.24.74; then the Caddy site, `APP_ORIGIN` and the deploy script change.
- **C8 and the rename deployed (2026-12-24, PR #11):** migration 0020 applied in production (21 migrations). First live try in the user's browser: the workspace showed the helper button, but nothing appeared on the Codeforces tab, and the server log shows no capture request. The helper only acted when the statement was already on the page at `document_idle`, and it stayed silent otherwise.
- **Helper 1.0.1 and README images (2026-12-24, user request):** on tabs opened from the workspace (`#cpteam`), the helper now shows its status box at once ("Waiting for the problem statement…"), watches the page for up to 60 s (for example while the student completes a Codeforces check), sends as soon as the statement appears, and says so if none was found. The workspace no longer refetches a blocked statement when the window regains focus; each refetch cost three blocked Codeforces requests. README: new screenshots under the myicpcteam name (mentor home, student home, workspace, statement helper page), a banner PNG re-rendered from the renamed SVG, a statement helper section, and an updated roadmap and test count. 244/244 tests pass. Checked in the browser pane with a simulated page; **not yet verified:** the real extension on live Codeforces.
- **Helper 1.0.1 deployed (PR #12), first real captures (2026-12-24):** the helper brought 2179A and 2195B into the user's workspace. Two faults showed. (1) Math lost its structure (`10^4` shown as "104"): a capture is the page after Codeforces' MathJax ran, and the parser dropped the `<script type="math/tex">` holding the TeX but kept the rendered preview spans. (2) On large screens a long statement ran past its pane instead of scrolling, because the scroller sat in a pane with only a max height.
- **Fix (2026-12-24, deployed in PR #13):** `restoreCapturedMath` (server/statements/parse.ts) runs on every capture before parsing. It puts the TeX back between Codeforces' delimiters (`$$$`, `$$$$$$` for display mode) and removes MathJax's rendered copies, so it works for every helper version and needs no reinstall. Stored captures that still contain MathJax markup are treated as absent, so the workspace offers the helper again and the next capture replaces them; no rows are deleted. The statement scroller is now a shrinking flex item in its pane (checked in the browser: 591 px visible, 1,859 px of content, scrolls inside the border). 246/246 tests pass.
- **README refresh (2026-12-24, user request):** C7 features (faculty and student accounts, mentor codes, club leads, student profiles) and C6 resource picks in Features; two-account quick start and local helper note; how statements are sourced; migrations 0000-0020; roadmap gains C7 and the own-domain item; helper captures named as private.
- **Per-handle accuracy check (2026-12-24, user request):** `npm run skill -- eval-handle <handle>` (script/skill-handle.ts) replays one Codeforces user's public history the way the server builds a skill, predicts each attempt before learning it, and scores attempts from `--since` (default: the priors' cutoff). It reports AUC and log loss against the rating-only baseline with a 95% bootstrap interval, and the solve rate below, inside and above the 40–70% stretch band. Public Codeforces API only; no database, no AI. `auc` and `logLoss` moved to script/metrics.ts so both commands share them. Tried on `tourist`: 721 scored attempts, model AUC 0.80 (0.72–0.88) vs baseline 0.82, no clear difference. Tests: tests/skill-handle.test.ts; 249/249 pass.
- **Target-track research (2026-12-24, user request):** docs/TARGET_TRACK_RESEARCH.md. The planner aims each problem at the right difficulty but doesn't plan toward the target by the deadline, and nothing measures whether plans raise ratings. Proposed: M1 time-to-target survival model (feasibility), M2 growth-from-practice model, M3 deadline-aware planner (prerequisite graph, forgetting, contest scheduling, re-planned daily), a randomized pilot comparison, and M4 offline RL only later. Found while checking: production runs `RECOMMENDER=rules`, so the skill model does not choose daily problems yet. Decisions T-D1 to T-D6 open; nothing built.
- **T1 started, waiting on data (2026-12-24):** the local denkCF dataset is unusable for time to target: every user in it was still active in November 2024 and 98% ended at 1200+, against 58.5% below 1200 in a full contest. The unbiased source is `contest.ratingChanges` (about 190 MB compressed for 2021-2026); the user approved the download.
- **T1 time-to-target model (2026-12-24):** `npm run target -- fetch|fit` (script/target.ts, target-fit.ts, rating-history.ts), server/training/target-model.ts and its weights. Fitted on 684 full contest lists. Passed its gate at 30, 90 and 180 days, failed at 364 (worst band 5.9 points off, limit 5). `GET /api/training/goal-odds` and the goal-page box are therefore limited to 180 days. 255/255 tests pass and the box was checked in the browser. That limit was chosen after the results, and the user approved deploying the six-month version knowing that.
- **Progress forecast (2026-12-24):** the progress page's straight-line projection is gone; its yes-or-no answer was wrong 35% of the time at 90 days. The page now shows the same goal estimate as Settings (GoalOddsText), so the two can't disagree. `ratingTrend` moved to script/target-fit.ts, where it stays as a baseline.
- **Solve-chance check (2026-12-26, FAILED its gate, kept as a record):** `npm run solve-chance -- fit` (script/solve-chance.ts) tests the skill picker's solve chance on 652,204 contest results from the T2 sample. Rules and results: docs/SOLVE_CHANCE_EVAL.md.
  - The current formula is off by about 9 points, and the personal skill estimate predicts contests much worse than the plain rating (log loss 0.42 against 0.22 after refitting both). Keep `RECOMMENDER=rules`.
  - **Topic numbers fixed (2026-12-26, user request, built and tested; deployed with the PR that adds this line):** Home, Profile and Progress showed that estimate, and the ten-problem sets took their difficulty from it. They now use the rating plus 9% of the topic offset (`topicLevel`). The order of topics is the same. `GET /api/training/skill` no longer returns `overall`. The bars on Home and Profile are now ordered lists, and the landing page says what the model is and isn't good at.
- **T2 growth model (2026-12-24, FAILED its gate, merged as a record):** `npm run growth -- fetch` (script/growth.ts, practice-history.ts) samples users from the T1 contest lists and downloads their submissions. Study rules and gate fixed in docs/GROWTH_MODEL_EVAL.md before the data was fetched. The user approved the 6,000-user download, started 2026-12-24. The model code (`npm run growth -- fit`, script/growth-fit.ts) was written during the download and tested on made-up data before the real fit. **Result:** practice amount improves predictions in both test groups; practice mix does not reliably (part 1 failed). Parts 2 and 3 passed. The planner is unchanged. The user chose to merge the tools and the failed result as a record.
- **T4 trial plan (2026-12-24, proposed):** docs/T4_TRIAL_PLAN.md. A club is too small to show a rating gain (about 1,900 students for 25 points over six months), so the plan tests whether adding a weekly contest changes practice, with students switching plans in random two-week blocks. Nothing is built. T4-D1 to T4-D4 await the user.
- **C9 club calendar (2026-12-24, built and tested):** a Calendar tab in each club.
  - **Contests:** `server/clubs/contest-feed.ts` loads upcoming contests from Codeforces (official API), AtCoder (its contest page), CodeChef and LeetCode (their public lists, not documented APIs) with one plain request each. It runs when someone opens a calendar and a site was last tried over 6 hours ago, or 30 minutes after a failure. A failed or changed site keeps its saved contests and shows a notice.
  - **Club entries:** `club_events` holds meetings and events. The `editCalendar` action allows owners, mentors and club leads; every member can read. Club contests are shown too.
  - **Google Calendar:** a link to Google's pre-filled event page. No Google sign-in, API or stored access; it's a one-time copy.
  - **Migration 0021** adds `contest_events`, `contest_sources` and `club_events`. The privacy page now mentions calendar events.
  - **Not included:** repeating events, reminders, and contests announced after a site's own list ends.
- **Faculty and student separation (2026-12-24, user report, built and tested):** faculty were shown the student Codeforces handle and rating-target setup.
  - `client/src/lib/workspace.ts` lists the student-only pages. Faculty who open one go to their clubs, including through a leftover `?next=` link.
  - Faculty have their own Settings page (account and appearance). Sheets, clubs, contests and the leaderboard leave out the faculty member's own progress, practice, Blitz and join controls.
  - Both sign-in pages show a Student / Faculty switch. Someone signed in with the other type is told so and can sign out. Signing out returns to that account type's page.
  - This separates the pages only. The server still accepts goal and handle requests from a faculty account; they affect only that account's own data. Account types still can't be changed after sign-up.
- **Progress and landing page (2026-12-25, user requests, built and tested; deployed with the PR that adds this line):**
  - Progress opens with "are you on track?": On track (5 in 10 or more similar users reached the target), Possible but a stretch (2 to 4), Unlikely by this date (fewer than 2), from the tested T1 estimate. Below it: the same estimate on the day the target was set, planned days practised, rated contests, weakest topics with a ten-problem set, and the rating chart with the deadline. Contests, submissions and attempts are under History; notes under Journal.
  - Migration 0024 (additive) adds `training_goals.target_set_at`, which changes only with the target or the date. Existing goals take their last save. `GET /api/training/track` is the caller's own only.
  - The landing page shows leagues, the on-track panel, the club tools and three setup steps for any club, using the real components with sample data. Claims that weren't true in production were removed: with `RECOMMENDER=rules` a daily pick has no stated reason. The privacy page now says that joining a leaderboard shows your streak.
- **Leagues and badges (2026-12-25, user request, deployed in PR #24):** seven leagues (Bronze to Champion; three steps each below Champion) and seven badges on the club leaderboard, plus a "Your league" block on the student Home.
  - Both come from the numbers the board already showed (active days, streak, topics over 30 days) and its existing score, never the rating (`shared/leagues.ts`). Nothing is stored and there is no migration, so a league or badge can be lost after a break.
  - Only members who joined the board are shown, as before. The Home block is the student's own. `server/practice/practice-stats.ts` serves both, so they agree.
- **Fuller student Home (2026-12-25, user request, deployed in PR #24):** seven additions, served by one read, `GET /api/home` (`server/home/service.ts`). No migration.
  - Today's problems with their status; the next three contests from the C9 feed and the student's clubs (a Codeforces round is always included when one is listed) with a countdown and a register link.
  - Problems to finish: tried in a finished contest in the last 180 days, never solved (the same problem in the other division counts), rated at most 400 above the student.
  - Last 7 days against the 7 before; club news from the last 14 days, without the caller's own additions; wins from the last 30 days; one blog post (algorithms blogs first).
  - All of it is the caller's own data or what their clubs already show them. Nothing new is shared with mentors or other students.
- **Wider Today and club cards (2026-12-25, user request, deployed in PR #24):** Today and Practice use the full window (up to 1920px), the editor is taller, and the statement stays in view while the code side scrolls.
  - The Clubs page shows each club as a card with a cover, initials, role, member count and shortcuts to three sections. The join and create forms are cards too.
- **Editable resources (2026-12-25, user request, built, tested and live):** the mentor home's Resources panel shows the club's own library links first, focus topics first, with add, edit and delete in place.
  - The built-in picks are now suggestions with an "Add to library" button; students see one only once it is added. The AI step still ranks only the built-in list.
  - Club leads can't open that panel (it uses students' results), so the Library page has the whole built-in list under "Suggestions to add" for every editor.
- **Club sidebar (2026-12-25, user request, built, tested and live):** inside a club the sidebar lists that club's sections (`clubSections` in `client/src/lib/navigation.ts`) instead of the general pages, with "All clubs" to go back. The tab row is gone.
  - Each section has its own address (`/clubs/:id?tab=contests`), so refresh, back and shared links work. A section the member can't open falls back to the club home.
  - The full banner, Leave club and the club lead's activity table are on the club home only; other sections start with a page title.
- **C10 club library (2026-12-25, user request, built and tested):** a Library tab in each club for links to notes, slides, videos and articles.
  - **Who:** owners, mentors and club leads add, edit and delete (`editLibrary` action); every member can read. Other clubs get 404.
  - **Links only:** no files are stored. Documents are shared as links, for example from Google Drive, and whoever owns the file controls access to it. Only http(s) links without a sign-in part are accepted, and each card shows the site it opens.
  - **Rules:** `shared/library.ts`. 500 links per club, each link once per club, optional free-text topic and note. A link stays when its author leaves, without their name.
  - **Server:** `server/clubs/library.ts`, `/api/clubs/:clubId/library`. **Migration 0022** adds `club_links`.
  - **Client:** `client/src/components/club-library.tsx`. The mentor home's Resources panel links to it; those picks still come from the fixed catalog, and library links are not used in recommendations or AI ranking.
  - **Not included:** file uploads, checking that links still work, and notifying students about new links.
- **C11 club tags on sheets (2026-12-25, user request, built and tested):** a sheet can be shared with several clubs, chosen while uploading.
  - Faculty uploads go to every club they run unless they untick one. For anyone else a sheet stays private until they choose. The tags can be changed on the sheet's page and are shown on its card. Famous sheets are unchanged: added first, shared from the sheet's page.
  - **Server:** `clubIds` on create and share, checked for each club in one transaction. A viewer only sees the names of clubs they are in. The rule from D39 stays: a sheet shows while its owner is still staff in that club.
  - **Migration 0023** adds `sheet_clubs`, copies every existing share into it, then drops `sheets.club_id`. The previous version can't run after it, so rolling back the code needs a new migration.
- **Missing problems (built, not deployed):** when a club contest or an assignment names a Codeforces problem that isn't in the saved list, the server fetches the latest list and looks again (`catalog.fetchLatest`). Everyone shares one fetch, at most every 10 minutes and with a 30-second wait, so typos don't reach Codeforces. The message says whether the problem isn't listed or Codeforces can't be reached. Tests: `tests/missing-problem.test.ts`. The test helpers now use an offline Codeforces client by default.
- **Renamed to mycpteam, with a Vercel link (2026-12-27, user request):** `shared/brand.ts`, the page title, the statement helper (its zip and folder are now `mycpteam-helper`), the README and the banner. Older entries here keep the old name.
  - `vercel-link/vercel.json` (repo root) makes a Vercel project that forwards every request to the Lightsail server, so visitors can use a `vercel.app` address. Nothing else runs on Vercel, and it holds no secrets.
  - **Public address switched to https://mycpteam.vercel.app (2026-12-27, user request):** `APP_ORIGIN` names it, and pages opened at the server's own address redirect there (`server/middlewares/front-proxy.ts`, `tests/front-proxy.test.ts`).
  - Vercel proves itself with `PROXY_SECRET`, held in `.env.production` and in the Vercel project. Only then is its `x-vercel-forwarded-for` used for the per-address limits; it is set in both places and was checked live on 2026-12-27. Setup: `deploy/README.md`, "A Vercel address".
- **Dark mode (2026-12-27, user request, live since PR #30):** Settings, Appearance, has Light (default), Dark and Same as device, for students and faculty. Saved with the accent in `users.appearance`, so no migration.
  - The browser also remembers the last mode, so `client/public/theme.js` can apply it before the first paint and on signed-out pages. Signing in applies that account's own mode.
  - Colours are the DESIGN.md dark tokens, in `client/src/index.css`. Text on pink, amber and green stays black. A new coloured block needs one of the usual fill classes or `on-color`; a large black band needs `ink-panel`.
  - Codeforces rank colours are lighter in dark mode so they can be read.
- **Full feature marketing (2026-12-27, user request):** the front page has a nine-tab product tour (`product-tour.tsx`), tools for students, club leads and mentors, and a "Ready for one club or many" section. The README lists every feature, a role table and the limits. Images are of a made-up club.
- **Landing page and README refresh (2026-12-27, user request, built and tested; deploy approved):** real phone screenshots (`client/public/shots/`), announcements and who's online on the front page; the README links the live site, has new screenshots under the current name, and lists features by who uses them. All screenshots use a made-up club.
- **Maths font fix (2026-12-27, live since PR #31):** the build wrote one small maths font (`KaTeX_Size3`, large brackets) into the CSS, which production's security policy blocks. Fonts now stay separate files (`vite.config.ts`); the policy is unchanged, and a test guards it.
- **Livelier pixel banner on Home (2026-12-27, user request, live since PR #30):** the coders hop in turn with their arms up and blink, the fire throws embers, a shooting star crosses now and then, and "Next quote" makes everyone cheer.
  - It plays by itself on every device, including those that ask for less motion (user decision, 2026-12-27). Pause is remembered in the browser.
  - Fixed: with animations on, the old hop moved all three coders to the left edge.
- **Handle preview, set difficulty, who's online, likely range (2026-12-26, user request, built and tested; deploy approved):**
  - **Try it with your handle:** `POST /api/tryout` (`server/tryout/`), public. One Codeforces call per new handle, at most 3 waiting and 200 an hour in total, 30 an hour per address. Answers stay in memory for 15 minutes; nothing is saved or logged.
  - **Easier / Stretch / Hard** for "Get 10 problems" (`setRange` in `shared/practice.ts`): two ratings each, starting 200 below, at, or 200 above the topic level. Focus sets now spread over the ratings in their range; before, a set took only the lowest rating when it had enough problems.
  - **Who's online:** off until a member turns it on, per club (migration 0026, `club_memberships.share_online`). Last activity is kept in memory only (`server/clubs/presence.ts`), so it needs a shared store before running more than one server process.
  - **Likely 90-day range:** shown on Progress to people rated under 1900, by the user's decision after it narrowly failed its gate for ratings 1900 to 2399 (docs/RATING_RANGE_EVAL.md).
  - Tests: `tests/tryout-online.test.ts`.
- **C13 club announcements (2026-12-26, user request, built and tested; deploy approved 2026-12-26):** a block at the top of the club home.
  - Owners, mentors and club leads post, edit and delete (`announce` in `server/clubs/access.ts`); every member reads; other clubs get 404.
  - An optional last day moves a post to "Earlier announcements". The newest three stay on top, and a new one is never hidden there.
  - Members other than the author see a notice on Home and a count in the sidebar, checked every 5 minutes. Opening the club marks it read. Edits don't notify again, and people who join later aren't told about old posts. In the app only: no email or push.
  - Migration 0025 adds `club_announcements` and `club_memberships.announcement_seen_id`. Limit: 100 per club. Tests: `tests/announcements.test.ts`.
- **C12 blogs (2026-12-25, user request, built and tested):** a Blogs page for students and faculty.
  - **Latest posts:** `server/blogs/service.ts` reads the RSS/Atom feeds of seven blogs listed in `shared/blogs.ts` when someone opens the page, at most every 12 hours each, or an hour after a failure. Only titles, dates, links and preview pictures are saved. A failing feed keeps its saved posts.
  - **Gallery:** each post is a card with the picture its feed gives, about 640 px wide. The server downloads it from a fixed list of hosts the first time someone sees it (`blog_images`, `GET /api/blogs/images/:key`), so readers' browsers never contact the blogs. That route is public and has its own limit, because one page asks for about 20 pictures. Posts without a picture get a coloured cover.
  - **Links only:** CP Digest, the two Codeforces lists and CodeChef publish no feed, so they appear as cards. AlgoMaster and ByteByteGo were added as extras.
  - **Migration 0023** also adds `blog_sources`, `blog_posts` and `blog_images`.
  - **Not included:** editing the list in the app, new-post notifications, and filtering out off-topic posts.
- **Limits for a shared college address (2026-12-25, built and tested, not committed or deployed):** the `/api` limit counted every student behind one address together, so about 25 open club homes would have used it up. All limiters except the contact form's, blog pictures' and the already per-account ones now live in `server/middlewares/limits.ts`. No migration and no new dependency.
  - **General:** 300 requests a minute per account when signed in, and still 300 per address for anonymous traffic (forged cookies included). A ceiling of 10,000 a minute per address runs before the session is read. An abusive account can therefore cause more session lookups than before, up to that ceiling.
  - **Sign-in:** 20 failed tries per address in 15 minutes, as before, but successful ones no longer count; at most 300 tries in total. A try counts while it runs, so more than 20 at the same instant are refused. Registration has its own 20 per address in 15 minutes.
  - **Now per account:** joining or creating a club, sheet changes, chat posts, sample runs, focus sets and result checks. Statements, coach requests, AI ranking and handle sync already were. The contact form (5 an hour) and blog pictures stay per address.
  - **Bounds that the per-address limits used to give:** at most 2 sample runs at once (30 waiting) and 3 Codeforces syncs at once (12 waiting), then "try again". A sync holds a database connection while it waits for Codeforces, and the pool has 10.
  - **Chat polling** already paused in hidden tabs (React Query's default); `tests/chat-polling.test.ts` keeps it that way.
  - **Measured locally** with `npx tsx script/load-students.ts <students> 1 2` (throwaway database, app on one core, 2 ms added to the database, busy development machine; not the real server). No request was refused by a limit.

    | Students, club home open | Polling | p50 / p95 / p99 | App CPU | All opening it within 5 s |
    |---|---|---|---|---|
    | 60 | 12 requests/s | 20 / 28 / 81 ms | 5% of a core | p50 1.1 s, p95 3.0 s, no errors |
    | 200 | 40 requests/s | 21 / 5001 / 5189 ms, 114 errors | 11% of a core | p50 10.8 s, p95 27.8 s, 215 of 1,200 failed (500) |
    | 200, leaderboard not requested | 40 requests/s | 20 / 24 / 29 ms | 13% of a core | p50 24 ms, p95 85 ms, no errors |
  - **Fixed on 2026-12-27 (see the top entry): the leaderboard.** `practiceStats` runs four queries per listed member for every viewer, which fills the pool of 10 when a large club opens its home together and makes other requests time out. The errors in the second row come from that.
  - **Changed on 2026-12-27 to 200 per address: first-day sign-ups.** Registration then allowed 20 accounts per address in 15 minutes, so a class of 60 registering together needs about 45 minutes. Opening the site and signing in takes about three anonymous requests, so about 100 students a minute can sign in from one address.
