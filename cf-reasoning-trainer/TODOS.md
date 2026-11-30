# TODOS

Deferred by /plan-ceo-review on 2026-11-28 (SCOPE REDUCTION). Each item needs its own phase review before it is built. The source design is `~/.gstack/projects/p1ll3chan-my-code-sheet/p1ll3chan-main-design-20261128-000656.md`.

## P1 before the paid pilot: plan (from the PR #2 review, decided 2026-11-30)

Build in this order; each step lands with a regression test that fails first. Not started.

### P1-a. Debrief decisions are per account (user decision D3): DONE 2026-11-30

Built as planned (migration `0010_debrief_decisions`, `training-review` operator CLI command). Remaining from this item: no test yet proves a non-validation error returns 500, and the debrief screen is still not browser-checked.

- **Problem:** `POST /api/training/assignments/:id/debrief` (`server/training/debrief.ts:56`) lets any registered account (registration is open, there are no roles) rewrite a shared analysis's concept mapping and flip `training_ready` for everyone.
- **Plan:**
  1. Migration 0010: `training_debrief_decisions(id, user_id → users, analysis_id → reasoning_analysis_versions, analysis_hash, decision 'accept'|'reject', rationale, concepts jsonb, created_at)`, indexed on (user_id, analysis_id, created_at).
  2. `debrief.decide` validates as today (`debriefDecision`, active concepts, matching evidence, one or two primary discoveries) and inserts only into that table. It no longer calls `recordDatasetTrainingReview` and no longer touches `problem_concept_relationships` or `reasoning_verification_results`.
  3. `debrief.get` returns the caller's own latest decision and concept choices; the shared mapping is shown read-only.
  4. The shared `training_ready` for dataset rows stays `machine_verified` plus an operator `human-training-review`, written only through `reviewTraining` from the operator CLI (`script/reasoning.ts`), like `reviewProof`.
  5. Bind the POST to what the user saw: GET returns `analysisId` and `candidateHash`, POST must send them, and a mismatch is 409 (TOCTOU, `debrief.ts:63`).
  6. Only validation failures map to 400; other errors go to the error handler as 500 (`debrief.ts:65`).
- **Tests:**
  - A second account's accept or reject leaves the shared tier and the shared mapping unchanged.
  - Each account sees only its own decision.
  - A stale `candidateHash` gets 409.
  - The operator CLI still promotes the analysis to training-ready.

### P1-b. One cgroup per judging run (user decision D4): DONE 2026-11-30

Built as planned: every compile, run and probe goes through `systemd-run --user --scope` with `TasksMax=64`, `MemoryMax` and `MemorySwapMax=0`. On an OOM, systemd stops the whole scope with SIGTERM, so exit 143 (and a SIGKILL that arrives before the CPU limit) is `memory_limit`. A machine without a user systemd session is `unavailable`. Note: a headless server needs `loginctl enable-linger` for the user, or every run will be `unavailable`.

- **Problem:** `server/reasoning/runner.ts` caps each process with prlimit but not the run as a whole. A forking program can exhaust host PIDs or RAM for up to 3x the time limit, and the 64 MB tmpfs is uncounted.
- **Plan:**
  1. Prefix every sandbox command (compile, run, probe) with `systemd-run --user --scope --quiet --collect -p TasksMax=64 -p MemoryMax=<memoryLimitMb + 64 MB tmpfs + 64 MB headroom> -p MemorySwapMax=0`. The compile uses its own `MemoryMax` (1 GB + headroom).
  2. Add `systemd-run` to `TOOLS`. The probe from the 2026-11-30 fix runs inside a scope, so a machine without a user systemd session reports `unavailable` before any paid call.
  3. A scope OOM kill counts as `memory_limit`; hitting the task limit counts as `runtime_error`.
- **Tests:**
  - A forking fixture gets a verdict within the wall clock, and the host task count stays bounded.
  - A fixture that fills its memory gets `memory_limit`.
  - A fake `systemd-run` that fails makes the runner `unavailable`.

### P1-c. Lease covers the solution and judge stages: DONE 2026-11-30

Built as planned, with one change: the index landed as migration `0011_official_tests_once` (0010 went to P1-a). A claim is identified by job id + `attempts`. The lease is extended (never shortened) before the solution call, before judging (compile + tests x 3 x time limit + 60 s) and before each official-tests write. A worker that lost its claim stops with `lease_lost` and writes no status, so the new owner's claim stands.

- **Problem:** the lease is set once at claim (`server/reasoning/service.ts:103`, `AI_TIMEOUT_MS*10+120` s). A large suite can outlive it, a second worker can claim the same job, and both write official-tests rows, so one pass and one fail can block the hash.
- **Plan:**
  1. In `officialTests`, before the solution call and before `judge`, extend `lease_until` with `where id=$job and status='running'`. Judging gets `tests × 3 × timeLimit + compile wall + margin`.
  2. Stop if the update matched no row, because another worker took the job.
  3. Migration 0010 also adds a partial unique index on `reasoning_verification_results (analysis_id, (evidence->>'analysisHash'), coalesce(evidence->>'testsHash', ''))` where `method='official-tests'`, and the inserts use on-conflict-do-nothing.
- **Tests:**
  - A job whose lease expires mid-judge and is re-claimed writes exactly one official-tests row.
  - The lease extension is visible while judging.

## Phase 5A-0 follow-ups (2026-11-28)

- **Paid pilot.** About 10 problems through `npm run lookahead` and an approved backfill. It needs the provider decision (OpenAI only, or an Anthropic adapter: code in `validateApproval`, `configHash`, pricing keys and an adapter) and a dollar cap.
- **Stale versions (M13).** A display-only `stale_versions` query for analyses whose statement is no longer the latest. Not built; `current_versions` already drops them from every tier.
- **Debrief UI check: done 2026-11-30** against a throwaway database seeded by the scripted model. The no-editorial, no-solution, accept, reject, private-decision and refetch paths, and the 375 px layout, all work. One bug found and fixed the same day: the concept weight box clamped on every keystroke (clearing snapped to 1, typing 50 gave 100). It now keeps the typed text and clamps to 1-100 on blur (`client/src/lib/debrief-weight.ts`, `tests/debrief-weight.test.ts`), rechecked in the browser.

## Phase 5A: Reasoning-aware recommender (CEO-3)

Build after Phase 5A-0 has produced at least 10 real `test-verified` fingerprints.

- **Skill model.** One row per user per dimension, holding value, evidence count and uncertainty. Dimensions are discovery, extension, proof, implementation, timed, hint dependence and transfer. Dimensions derived from the timer work from day one. Concept dimensions read `test-verified` fingerprints, and weight `training-ready` ones higher.
- **Six policies** from `Prompt.pdf`, as transparent scoring functions over `knowledge.search()`. When the `test-verified` pool is empty they fall back to `server/training/planner.ts`, and each card is labeled with which mode produced it.
- **Explanations** use only data from the user's side plus `SafeProblem` fields: policy name, the dimension it targets, the user's own evidence, rating relative to the band, and planned minutes. No reasoning field from the problem may reach a card before the attempt.
- **Evaluation** against the current planner: every card records its policy version and a baseline counterfactual.

## Phase 5B: Progressive Socratic coach (CEO-4)

Follow `Prompt.pdf` 5B, with these changes:
- The coach reads `test-verified` analyses, labeled machine-verified.
- It may show a full proof only from `proof-reviewed` analyses.
- Decide whether `reviewProof` may accept processing-allowed, non-shareable (`licensed-dataset`) statements. Today it requires `sharingAllowed` (`server/reasoning/service.ts:289`), so dataset analyses can't reach `proof-reviewed` (CEO-12).

## Phase 5C: Source-code analysis (CEO-4)

Follow `Prompt.pdf` 5C. Code comes only from the user, pasted or uploaded, because the Codeforces API returns no source. The Phase 5A-R `bwrap` runner can be reused for isolated execution.

## Phase 6: Weekly sync and trends (CEO-4)

Follow `Prompt.pdf` 6, with these changes:
- Trend statistics show coverage and sample size, and are hidden below a minimum sample. That minimum is decided in the Phase 6 review.
- Problems from contests after the dataset ends (early 2025) are queued but marked statement-unavailable until a source is decided.

## Phase 7: Gamification, deadlines, forecasts (CEO-4)

Follow `Prompt.pdf` 7. It is deterministic and needs no AI.

## Phase 8: Release review (CEO-4)

Follow `Prompt.pdf` 8.

## Repo: GitHub push credentials on the Linux machine (eng review D10, P2)

- **What:** set up push access to `p1ll3chan/my-code-sheet` on this machine, with an SSH key or an HTTPS token.
- **Why:** `git fetch` over SSH fails with "Permission denied (publickey)". Until this is fixed, the restructured repo exists only locally.
- **Pros:** gives the work a remote backup and lets the restructure reach GitHub.
- **Cons:** you have to create or authorize a GitHub credential yourself.
- **Context:** the nested clone uses HTTPS. Confirm the remote tip first with `git ls-remote https://github.com/p1ll3chan/my-code-sheet.git main`. No push is approved by any review.
- **Depends on:** the D5 sync and the restructure commit.

## UI: align Settings, Progress and Auth with DESIGN.md (design review D10, P3)

- **What:** remove the card stacks and use utility headings and the DESIGN.md tokens on `pages/training-settings.tsx`, `pages/progress-history.tsx` and `pages/auth-page.tsx`.
- **Why:** the design review (2026-11-28) went deep only on the practice loop. These screens keep the stacked-card pattern the dashboard is dropping (D6).
- **Pros:** the app looks like one product, with less template feel.
- **Cons:** about 1 day of human work (CC about 30 min) once DESIGN.md exists.
- **Context:** the approved design decisions D2-D9 are in the design-review log. Follow the same app UI rules: cards only when the card is the interaction.
- **Depends on:** `/design-consultation` producing DESIGN.md (D7).

## Operator: `runner:check` sandbox self-test (DX review 2, D12, P2)

- **What:** `npm run runner:check` compiles the committed `tests/fixtures/runner/*.cpp` in the bwrap sandbox and prints each verdict against its expected one. Spends nothing.
- **Why:** today a missing `bwrap`, `g++` or `prlimit` shows up only when a batch stops as `blocked (runner_unavailable)`. That happens before any paid call, but after the plan and approval work is done.
- **Pros:** proves the sandbox on a fresh machine before money is involved. Takes seconds.
- **Cons:** one more script to keep in sync with the fixtures. About 2 hours of human work (CC about 15 min).
- **Context:** reuses `judge()` and `runnerAvailable()` in `server/reasoning/runner.ts`. Use the `ERROR <CODE> ... Fix:` style of `script/lookahead.ts`. This was the alternative to verdict lines in DX review 2 (D5 B), so it was deferred, not rejected.
- **Depends on:** nothing.

## Operator: reconcile unknown paid calls (DX review 2, D13, P2)

- **What:** `npm run reasoning:backfill -- reconcile <job-id> --actual-usd <n> --note <text>` records the actual cost of a paid call whose outcome is unknown, after the operator checks the provider dashboard. That unblocks the batch.
- **Why:** an ambiguous call raises `usage_reconciliation_required` (`server/reasoning/service.ts:163`), keeps its reservation and blocks further paid calls. `status <batch-id>` shows `unresolved_calls`, but no command or doc says how to resolve one. Today the only way out is hand SQL.
- **Pros:** one flaky network call no longer leaves the paid pilot batch blocked with no exit.
- **Cons:** a new write path into the spend ledger. Needs its own eng review. About 4 hours of human work (CC about 30 min).
- **Context:** `docs/PHASE4_FINAL_REPORT.md:100` says automatic reconciliation is not built. The blocked-batch error from DX review 2 T1 should point at `status <id>` and at this TODO.
- **Depends on:** the paid-pilot provider and budget decisions.

## Operator: time one real weekly loop after the pilot (DX review 2, D14, P3)

- **What:** after the paid pilot, run `/devex-review` once and time the loop from "decide to analyze" to `run` printing verdict lines, including the `AI_APPROVED_PROBLEM_KEYS` edit. Record both the "batch created" and the "verdicts shown" times.
- **Why:** the 2-5 minute target and the 15-25 minute baseline are both estimates; nothing measures them.
- **Pros:** the next DX review has a measured number to compare against.
- **Cons:** it happens only if someone runs it. One-time, with no telemetry code.
- **Context:** see "DevEx Review 2" in the design doc `p1ll3chan-main-design-20261128-000656.md` (DX2-D4 target, outside-voice finding #10).
- **Depends on:** the paid pilot.

## Dataset: generated-test fallback (E1, next task after this branch, P1)

- **What:** for lookahead problems without a complete official test set, download only that contest's `generated_tests/test_cases_<contest>.parquet` at the pinned revision, on demand. Store the official tests plus a deterministic sample of generated tests within the 8 MB cap, always including the largest inputs, as a `problem_test_sets` row with source `official+generated-sample` (the schema already allows it, `server/db/schema.ts:233`).
- **Why:** you decided E1-reopen A on 2026-11-27, after the probe found 71 usable problems in your band, below your 100 threshold. Eng review D6 confirmed it: build it before the second lookahead batch.
- **Pros:** more problems in your band can be machine-verified. It also lowers the tag skew of the official-only pool.
- **Cons:** adds a network downloader and a test sampler. About 2 days of human work (CC about 1 hour).
- **Context:** reconcile the probe's 71 with lookahead's `eligible: 140` (`server/training/lookahead.ts:44`, counted before exclusions) as part of this task. The UI must say which test source verified an analysis.
- **Depends on:** this branch's eng-review fixes (sandbox probe, no-program ending) landing first.

## Reasoning: re-solve only the solution stage (eng review D11, P3)

- **What:** `npm run reasoning:backfill -- resolve <batch-id>`, or similar, re-runs only the fifth (C++ solution) call for analyses that ended with "no usable program" or failed tests under an older solution prompt. It reuses the stored analysis, blind and critique, so it pays one call, not five.
- **Why:** eng review D8 keys solution reuse on analysisHash plus solution prompt hash, but nothing triggers a re-solve. An improved `SOLUTION_VERSION` helps only newly analyzed problems.
- **Pros:** cheap recovery of analyses that failed only because of the solution prompt.
- **Cons:** a second paid entry point, which must go through the DX2 approval flow. About 3 hours of human work (CC about 20 min).
- **Context:** see the eng-review report `restructure-cf-reasoning-trainer-eng-review-20261128-185002.md`, rows R3 and R7.
- **Depends on:** D8 being built, and the paid pilot showing how often solutions fail.
