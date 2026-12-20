# Let's GO CPTeam (cf-reasoning-trainer) — Development Instructions

We are building a CP-club platform: a place for beginners to run a competitive programming club at their school or college, with mentors and students, daily Codeforces problem recommendations toward a target rating, problem sheets from Excel, club contests and blitz matches, and AI resource recommendations for mentors. The plan, decisions and phases are in [docs/CLUB_PLATFORM_PLAN.md](docs/CLUB_PLATFORM_PLAN.md) (pivot of 2026-12-12; the single-player trainer is its foundation).

The original repository at `../my-code-sheet` is read-only reference. All development must happen in the current new project workspace.

## Product Constraints

- Club features are in scope: clubs, mentor and student roles, mentor dashboards, problem sheets uploaded from Excel, club contests and blitz matches. Contests and blitz use Codeforces problems and read verdicts through the official API; never submit on a student's behalf.
- A mentor sees a student's data only while the student is a member of the mentor's club.
- Recommend daily problems with the per-topic skill model (docs/CLUB_PLATFORM_PLAN.md, C2), rated 800–3500.
- The LLM problem-analysis pipeline is frozen (D8): keep its code and tests, add nothing.
- Analyze Codeforces problems rated 1200–2000 inclusive (frozen LLM pipeline scope).
- Store independently derived reasoning classifications and verified mathematical insights.
- Analyze individual Codeforces profiles, ratings, contests and submissions.
- Provide personalized training toward a target rating and deadline.
- Generate adaptive daily problem assignments.
- Track real thinking time, independent discovery, assistance and implementation progress.
- Incorporate recent Codeforces problem-style trends.
- Refresh the problem catalog and knowledge base weekly.
- Provide personal gamification and progress tracking.

Do not implement Kanban boards, public (cross-club) leaderboards, a remote judge or bot accounts.

## Architecture Principles

1. Prefer the original React, TypeScript, Vite, Express and Drizzle architecture.
2. Reuse functioning code instead of rewriting everything.
3. Do not introduce additional frameworks or services without justification.
4. Separate deterministic scheduling from LLM-based mathematical analysis.
5. Keep one persistent problem catalog shared by all user accounts.
6. Keep each user's training and submission history private.
7. Use database migrations and preserve data integrity.
8. Keep API keys server-side.
9. Do not copy sensitive files or secrets from the original repository.
10. Do not modify the original repository.

## AI Rules

- No paid AI requests unless the current phase explicitly authorizes them.
- Do not perform bulk AI analysis without explicit approval.
- Do not use Codeforces tags or editorials as inputs to initial problem classification (LLM analysis). Tags may be stored and used by the skill-model recommender and mentor views.
- Require authorized problem statements for analysis.
- Store model and prompt versions, uncertainty and verification status.
- Never claim mathematical verification without supporting evidence.
- Use mocks during development whenever possible.

## Engineering Workflow

Work only on the current authorized phase.

Before significant changes, identify the relevant existing code and the smallest reasonable implementation.

After changes:

- Run appropriate tests and type checks.
- Run the build when relevant.
- Inspect the diff for unintended changes.
- Record remaining issues.
- Update `PHASE_STATUS.md` with a concise handoff.

Do not repeatedly rewrite the entire project documentation.

Do not add unnecessary dependencies.

Do not commit, push, deploy or start production jobs without explicit permission.

## Required Final Report

At the end of each task, provide:

1. What was implemented.
2. Important files changed.
3. Tests actually executed and results.
4. Security or correctness concerns.
5. Any unfinished requirements.
6. Whether the phase acceptance criteria are satisfied.

Stop at the end of the current phase. Do not begin the next phase automatically.
