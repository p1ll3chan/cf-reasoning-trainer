<p align="center">
  <img src="cf-reasoning-trainer/docs/assets/banner.png" alt="mycpteam: daily Codeforces practice for every member, one place for the whole club." width="880">
</p>

<p align="center">
  <a href="cf-reasoning-trainer/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-111111.svg"></a>
  <img alt="Node 24" src="https://img.shields.io/badge/node-24.x-4ADE80.svg?labelColor=111111">
  <img alt="TypeScript strict" src="https://img.shields.io/badge/TypeScript-strict-EC4899.svg?labelColor=111111">
  <img alt="PostgreSQL 17" src="https://img.shields.io/badge/PostgreSQL-17-FBBF24.svg?labelColor=111111">
  <img alt="340 tests" src="https://img.shields.io/badge/tests-340%20passing-4ADE80.svg?labelColor=111111">
</p>

<p align="center"><b><a href="https://mycpteam.vercel.app">Open mycpteam.vercel.app</a></b> · free during the beta</p>

**mycpteam** is the practice space for school and college competitive programming clubs. Each member gets a daily Codeforces plan sized to their rating and weak topics. Mentors get one screen that shows who practised today and who needs a hand. The whole club gets sheets, contests and a reason to show up tomorrow.

> *"The right way of consistency is together."*

---

## The goal

<p align="center">
  <img src="cf-reasoning-trainer/docs/assets/goal.png" alt="The goal: every member practises every day, and nobody practises alone. 1. The mentor sets the direction. 2. Each student gets today's plan. 3. They solve on Codeforces. 4. The club sees the progress, and the mentor adjusts for tomorrow." width="880">
</p>

Most CP clubs run on a group chat and a spreadsheet. Practice happens alone, mentors can't see who is stuck until the contest, and motivation fades after the first month. mycpteam aims to fix three things:

- **Every member knows what to solve today.** No more scrolling the problemset. The plan picks problems just above your level in the topics you're weakest at, and fits them into the minutes you have.
- **Mentors see the club at a glance.** Who practised today, who has gone quiet for three days, whose rating is slipping, and who asked for help.
- **Practice feels like a team sport.** Shared sheets, club contests, 1v1 blitz races and an opt-in leaderboard that ranks consistency, not rating.

## What it looks like

**Student home.** Today's problems, the next contests to register for, the target rating and a private practice streak. Below that: unfinished contest problems, the week so far, club news and recent wins.

<p align="center"><img src="cf-reasoning-trainer/docs/assets/screen-student.jpg" alt="Student home: a welcome with rating 1184, a 1300 target and a 31-day streak, a club announcement, the pixel crew with a quote, today's two problems and the upcoming contests." width="880"></p>

**Dark mode.** Light, dark or the same as the device, with a choice of accent colours and backgrounds. The choice follows the account.

<p align="center"><img src="cf-reasoning-trainer/docs/assets/screen-dark.jpg" alt="The same student home in dark mode." width="880"></p>

**Mentor home.** The club today, in one panel. Each student's row shows what they did today, their last 7 days, rating trend, assignments and when they were last active.

<p align="center"><img src="cf-reasoning-trainer/docs/assets/screen-mentor.jpg" alt="Mentor home: 4 of 5 students practised today, 8 problems solved, 1 student idle for 3 days or more, 2 requests waiting, the students who need a look, and a table of each student's activity, rating and assignments." width="880"></p>

**Club page.** Announcements, who's online, chat and the leaderboard, with the club's calendar, contests, sheets and library in the sidebar.

<p align="center"><img src="cf-reasoning-trainer/docs/assets/screen-club.jpg" alt="Club page: an announcement about a practice contest on Saturday, the members online now, club chat, and a leaderboard with leagues and streaks." width="880"></p>

**Workspace.** The problem, a C++ editor, a sample runner, notes and coach requests on one page. Accepted verdicts sync back from Codeforces.

<p align="center"><img src="cf-reasoning-trainer/docs/assets/screen-workspace.jpg" alt="Workspace: the statement of a sample problem on the left, and a C++ editor with Run samples on the right." width="880"></p>

**Statement helper.** Codeforces blocks servers from reading problem pages. Students can install a small browser extension that brings the statement they open on Codeforces into their workspace. It reads only that page, and the copy it brings back is visible only to them. Without it, the workspace links to Codeforces and the samples can be added by hand.

<p align="center"><img src="cf-reasoning-trainer/docs/assets/screen-helper.jpg" alt="Statement helper page: a Download the helper button, four install steps (download and unzip, open extensions, turn on developer mode, load unpacked) and a box explaining what the helper reads." width="880"></p>

<sub>Screenshots are from a demo club with made-up members and history. The problem in the workspace was written for the screenshot.</sub>

## Features

**Before signing up**
- **Try it with your handle:** enter a Codeforces handle on the front page and see how often similar users reached the next targets. Nothing is saved.

**For students**
- **Today's plan:** daily problems chosen from your rating, target and weak topics, sized to the minutes you have.
- **Workspace:** each problem's statement and samples, an editor, a sandboxed sample runner and notes.
- **Am I on track?** See how often Codeforces users with a similar rating reached your target in the same time, up to six months ahead, and whether your own odds are improving. Under 1900, you also see a likely rating range for the next 90 days.
- **Weak topics, with a fix:** get ten problems on any weak topic: easier, stretch or hard.
- **Problem sheets:** famous lists such as Striver A2Z, Striver SDE, AtCoder Typical 90 and AOJ PCK, or your own from Excel or CSV.
- **Progress:** rating history, a private 26-week practice heatmap and a journal.
- **Leagues and badges:** Bronze to Champion, earned by practising often and trying new topics, never by rating.
- **Blogs:** the newest posts from competitive programming and algorithm blogs.
- **Your look:** light or dark mode, accent colour and background.

**For the whole club**
- **Announcements** at the top of the club page, with a notice in the app for every member.
- **Calendar:** club sessions next to upcoming Codeforces, AtCoder, CodeChef and LeetCode contests.
- **Contests, races and chat:** club rounds with standings, 1v1 blitz races and a club chat.
- **Leaderboard and online status,** both only for members who turn them on.
- **Library:** links to notes, slides and videos, sorted by topic. Mentors and club leads add them.

**For mentors (faculty accounts)**
- **Mentor home:** the club today, with "needs a look" flags.
- **Student profiles:** rating, topic strengths over the last 180 days, recent submissions, assignments and club-sheet progress.
- **Assignments** with due dates and comment threads, and **sheets shared** with one or more clubs.
- **Coach requests:** students send questions, and mentors get a Monday digest and reply in the app.
- **Resource picks:** books, courses and practice sets matched to a student's weak topics and level, with optional AI ranking that sees only anonymous numbers and has a spending cap.
- **Invite codes and club leads:** separate student and mentor codes, and a "club lead" role for a student who helps run the club. Leads see the club's weekly activity, never ratings, handles or submissions.

**Privacy by design.** Students can see what is shared with their mentors. Mentors see Codeforces data, club assignments and progress on club sheets, and only while the student is in the club. Personal sheets, targets, journal notes, daily plans and statements brought in by the helper stay private. A streak is shown to the club only if the member joins the leaderboard.

## Quick start

You need Node 24 (see [`.nvmrc`](cf-reasoning-trainer/.nvmrc)) and npm 11. PostgreSQL 17 is downloaded and run for you on loopback, so you don't need Docker.

```bash
cd cf-reasoning-trainer
npm ci --ignore-scripts --no-audit --no-fund
npm run setup:local   # once: fresh credentials and a local database
npm run dev           # starts the database and the app
```

Open <http://127.0.0.1:5000> (use this exact origin). There are two kinds of account:
1. **Faculty** (sign up at `/faculty/auth`): create a club and share its student or mentor invite code.
2. **Student** (sign up at `/auth`): connect your Codeforces handle, set a target and join a club with its code.

To try the statement helper locally, sign in, download it from `/statement-helper` and load it unpacked in a Chromium-based browser; it already allows `127.0.0.1:5000`.

**Run samples** needs Linux with `bwrap`, `g++`, `prlimit` and a user systemd session. Without them, the rest of the app still works.

To deploy to a server, see [`deploy/README.md`](cf-reasoning-trainer/deploy/README.md): one Ubuntu VPS with Caddy for HTTPS and Neon PostgreSQL. The public address is a small Vercel project ([`vercel-link/`](vercel-link/)) that forwards every request to that server.

## Tests

```bash
npm run check          # TypeScript, strict
npm test               # 340 tests against real, disposable PostgreSQL databases
npm run verify:files   # no secrets, credentials or copied artifacts in the source
```

The tests use real databases rather than mocks. They cover:
- the club privacy rules, for example that no club route returns a student's streak or daily plan;
- the roles and invite flow;
- the skill model and the planner;
- statement parsing from saved Codeforces pages;
- sandbox escapes and resource limits.

## Under the hood

- **Stack:**
  - client: React 18, Vite, Tailwind and shadcn/ui;
  - server: Express, Passport, Drizzle ORM and PostgreSQL 17;
  - tests: Node's built-in test runner.
- **Statements:** Codeforces' Cloudflare check blocks server requests for problem pages, so statements come from a server cache, from the reader's own helper capture, or from a live fetch when one gets through. The server re-parses each capture, checks it against the problem, and turns the page's rendered MathJax back into TeX for KaTeX.
- **Skill model (C2):** each member has a skill estimate per topic and rating band, updated after every submission. The planner picks problems the member has a 40–70% chance of solving. On 2.27M later Codeforces attempts it reaches an AUC of 0.799, against 0.742 for a rating-only baseline. See [SKILL_MODEL_EVAL.md](cf-reasoning-trainer/docs/SKILL_MODEL_EVAL.md). To score it on one Codeforces user, run `npm run skill -- eval-handle <handle>`.
- **Sandbox:** code runs inside `bwrap` with no network, a read-only toolchain, `prlimit` caps and one systemd scope per run. See [`runner.ts`](cf-reasoning-trainer/server/reasoning/runner.ts).
- **Verified reasoning pipeline (paused):** this project started as a single-player trainer whose LLM analyses had to pass every official test before a student saw them. That pipeline is still in the codebase, off by default and behind spend gates. See [ARCHITECTURE.md](cf-reasoning-trainer/docs/ARCHITECTURE.md) and [VERIFICATION_SPEC.md](cf-reasoning-trainer/docs/VERIFICATION_SPEC.md).

## Repository layout

```text
cf-reasoning-trainer/
  client/            React app: dashboard, today, workspace, clubs, sheets, progress
  server/clubs/      clubs, roles, invites, assignments, mentor overview
  server/training/   skill model, daily planner, target odds, timer
  server/practice/   workspaces, leagues, contests, blitz races and chat
  server/home/       the student Home feed
  server/statements/ Codeforces statement fetch, parse, cache and helper captures
  extension/         the statement helper browser extension (Manifest V3)
  shared/            types, brand and sheet templates shared by client and server
  migrations/        reviewed, additive SQL migrations (0000-0026)
  deploy/            VPS setup, systemd service and deploy script
  docs/              plans, specs, evaluations and design (DESIGN.md is one level up)
  tests/             integration tests against disposable PostgreSQL
vercel-link/         forwards mycpteam.vercel.app to the server
my-code-sheet/       the original practice-sheet app this project grew from (read-only)
```

## Roadmap

- [x] **C1:** clubs, roles, invites, assignments and privacy
- [x] **C2:** skill model and daily recommendations
- [x] **C3:** problem sheets, plus the redesigned front page and dashboard
- [x] **C4:** club contests, blitz races, chat and the opt-in leaderboard
- [x] Codeforces statements in the workspace, coach requests and famous sheets
- [x] **C5 (first slice):** mentor home
- [x] First deployment, with automatic deploys from `main`
- [ ] **C5:** per-student topic views for mentors (needs a privacy decision first)
- [x] **C6:** AI resource recommendations for mentors
- [x] **C7:** faculty and student accounts, club leads and student profiles
- [x] **C8:** statement helper browser extension
- [x] Club calendar, library and announcements
- [x] Leagues, a fuller student Home, blogs and target odds
- [x] Public address at [mycpteam.vercel.app](https://mycpteam.vercel.app)
- [x] Dark mode
- [ ] Own domain

The plan and its decisions are in [CLUB_PLATFORM_PLAN.md](cf-reasoning-trainer/docs/CLUB_PLATFORM_PLAN.md). The status of each phase is in [PHASE_STATUS.md](cf-reasoning-trainer/PHASE_STATUS.md).

## Contributing

Issues and pull requests are welcome. Before opening a PR:
- Run `npm run check`, `npm test` and `npm run verify:files`.
- Add a migration for any schema change (`npm run db:generate`), and never edit one that has been applied.
- Follow [DESIGN.md](cf-reasoning-trainer/DESIGN.md) for UI work.
- Keep student data inside the sharing rules shown on the club's sharing page.

## Data and licensing

- **Code:** MIT License, see [LICENSE](cf-reasoning-trainer/LICENSE). Third-party code and packages are listed in [NOTICE.md](cf-reasoning-trainer/NOTICE.md).
- **Codeforces:** problems and statements are © Codeforces. The app links to Codeforces and shows cached statements only to signed-in users. A statement brought in by the helper is stored for the student who captured it and shown to no one else.
- **Datasets:**
  - The skill-model priors come from [`denkCF/UsersCodeforcesSubmissionsEnd2024`](https://huggingface.co/datasets/denkCF/UsersCodeforcesSubmissionsEnd2024) (CC BY 4.0, anonymized handles).
  - Official tests for the paused reasoning pipeline come from [`open-r1/codeforces`](https://huggingface.co/datasets/open-r1/codeforces).

  No raw dataset rows are shipped.
- **Fonts in the images:** Bricolage Grotesque, Instrument Sans and JetBrains Mono, all under the SIL Open Font License.
