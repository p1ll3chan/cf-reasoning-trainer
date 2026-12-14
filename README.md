<p align="center">
  <img src="cf-reasoning-trainer/docs/assets/banner.png" alt="CF Reasoning Trainer: Build your reasoning. Track your personal progress." width="504">
</p>

<p align="center">
  <a href="cf-reasoning-trainer/LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue.svg"></a>
  <img alt="Node 24" src="https://img.shields.io/badge/node-24.x-339933.svg">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6.svg">
  <img alt="PostgreSQL 17" src="https://img.shields.io/badge/PostgreSQL-17-4169E1.svg">
  <img alt="Status: pre-pilot" src="https://img.shields.io/badge/status-pre--pilot-orange.svg">
</p>

**CF Reasoning Trainer** is a self-hosted, single-player training app for competitive programmers, built around an LLM reasoning pipeline whose output is checked by execution, not trusted on sight.

Most practice tools tell you *which* problem to solve next. This one asks *what thinking a problem trains*, such as an invariant, an exchange argument or a change of representation. It then builds a daily plan around your Codeforces history and checks every machine-written analysis against the problem's official tests before you ever see it.

> **Project status:** the full pipeline is built and tested (127 tests) with a scripted model. No paid model run has happened on real problems yet; the first pilot (about 10 problems) waits on a provider and budget decision. See [Roadmap](#roadmap).

---

## Why this exists

Large language models can write convincing solutions to competitive programming problems, and convincing is not the same as correct. A trainer that feeds you a wrong "key insight" is worse than no trainer. This project treats every model output as a *claim* and promotes it only with evidence:

1. **Separate the math from the labels.** The model first derives the mathematics from the statement alone, frozen before any training labels are assigned.
2. **Check it independently.** A second, blind derivation from the statement alone, then a critique that compares the two and looks for contradictions.
3. **Execute it.** A fresh model call writes a C++17 program *from the frozen analysis only*. A sandboxed judge runs it against the problem's official tests.
4. **Keep a human in the loop.** You see the analysis only after you have attempted the problem, and you decide whether it trains you.

## How it works

```mermaid
flowchart LR
  S[Problem statement<br/>tags and editorial withheld] --> A[1. Analysis<br/>mathematics only]
  A --> C[2. Classification<br/>training labels]
  S --> B[3. Blind derivation<br/>statement only]
  B --> K[4. Critique]
  A --> K
  K -->|no contradiction| R[5. Reference solution<br/>C++17 from the analysis]
  R --> J[Sandboxed judge<br/>official tests]
  J -->|all pass| TV([Machine-verified])
  TV --> D[Post-attempt debrief<br/>your private accept / reject]
  TV --> O[Operator review]
  O --> TR([Training-ready])
```

### Trust tiers

| Tier | What it takes | Who sees it |
|---|---|---|
| **Complete candidate** | A full analysis passed schema checks | Coverage counts only |
| **Machine-verified** | Non-failing critique **and** a program written from the analysis passed every official test of the *current* test set | You, after you finish or give up |
| **Training-ready** | Machine-verified **plus** an operator review that maps the problem to active concepts | Every account (the shared tier) |

A passing test run supports the algorithm; it is not a proof, and the app says so. Problems that need a special checker, interaction or file I/O are never judged by exact match, so they never reach machine-verified.

### What the model never sees

- **Tags and editorials** go to a quarantined table that no analysis prompt reads. A test fails if any other server module refers to that table. Editorials appear only in the post-attempt debrief.
- **Your own solutions and history.** Analysis is about the problem, not the person.

### The sandbox

Model-written code runs only through [`runner.ts`](cf-reasoning-trainer/server/reasoning/runner.ts):

- **Isolation:** `bwrap` with every namespace unshared (no network), a read-only toolchain, no `/home` or `/etc`, and a private 64 MB `/tmp`.
- **Per-process limits:** `prlimit` for CPU, address space and output.
- **Whole-run limits:** every compile and run is one systemd user scope (`TasksMax`, `MemoryMax`, no swap), so a forking program can't multiply its limits.
- **Machine failures are not verdicts.** A sandbox that fails to start is reported as unavailable, never as a wrong answer, and this is checked before any paid model call.

### Reasoning taxonomy

Problems are mapped to 72 concepts across 7 facets (`reasoning-taxonomy/0.2`): primary discoveries, supporting observations, proof techniques, algorithmic techniques, discovery obstacles, prerequisites and transferable skills. See [REASONING_TAXONOMY.md](cf-reasoning-trainer/docs/REASONING_TAXONOMY.md).

## Features

**For the trainee (web app)**
- Imports your public Codeforces rating, contests and full submission history.
- Plans each day for a target rating and deadline. The plan is deterministic and capped by your available minutes, and it avoids problems you have solved or were assigned recently.
- Times thinking, pauses and implementation separately, and records observations, hints, editorial use and outcomes.
- Adjusts the day: take a break, set a recovery day or change your available minutes.
- Opens a post-attempt debrief with the analysis, test evidence, reference program and editorial. Your accept or reject is private to your account.
- Shows progress by difficulty band, contest history and a private practice journal.

**For the operator (CLI)**
- `catalog:sync` refreshes the Codeforces problem catalog.
- `dataset:import` imports statements and official tests from [`open-r1/codeforces`](https://huggingface.co/datasets/open-r1/codeforces) at a pinned revision.
- `skill -- spike|fit|eval` fits and evaluates the C2 skill-model recommender on [`denkCF/UsersCodeforcesSubmissionsEnd2024`](https://huggingface.co/datasets/denkCF/UsersCodeforcesSubmissionsEnd2024).
- `lookahead` picks the next ~50 problems worth analyzing around your current band.
- `reasoning:backfill` plans, approves and runs analysis batches, with call counts and a cost estimate before anything is spent.
- `reasoning:evaluate` runs the mathematical-quality evaluation harness.

## Spend safety

Paid model calls are off by default. A live run requires **all** of the following:
- AI enabled with dry-run off;
- every problem key on an explicit allowlist;
- an approval bound to the exact hash of a frozen plan;
- confirmed per-token prices;
- a global spend cap and a per-batch budget.

Each call reserves its worst-case cost before it is sent. If a call's outcome is unknown, the job stops for operator reconciliation instead of retrying and paying again.

## Quick start

Requirements:
- Node 24 (see [`.nvmrc`](cf-reasoning-trainer/.nvmrc)) and npm 11.
- For the judge only: Linux with `bwrap`, `g++`, `prlimit` and a user systemd session.

PostgreSQL 17 is downloaded and managed for you on loopback; no Docker needed.

```bash
cd cf-reasoning-trainer
npm ci --ignore-scripts --no-audit --no-fund
npm run setup:local   # fresh credentials and a local database, once
npm run dev           # starts the database and the app together
```

Open <http://127.0.0.1:5000> (use this exact origin), register, then:
1. In **Training Settings**, set a goal and connect your Codeforces handle.
2. Open **Today's Training**.

Stop with Ctrl+C. The full operator guide (dataset import, backfill, evaluation, production deployment) is in [cf-reasoning-trainer/README.md](cf-reasoning-trainer/README.md).

## Tests

```bash
npm run check          # TypeScript, strict
npm test               # 127 tests against real disposable PostgreSQL databases
npm run verify:files   # no secrets, credentials or copied artifacts in the source
```

The tests use real PostgreSQL databases, not mocks, plus a scripted model that drives the live code path without network or cost. They cover sandbox escapes and resource limits (network, filesystem writes, fork bombs, memory fan-out, output floods), trust-tier rules across 108 source, tier and mode combinations, spend gates, and the debrief's ownership and spoiler rules.

## Tech stack

React 18, Vite, Tailwind and shadcn/ui on the client. Express, Passport, Drizzle ORM and PostgreSQL 17 on the server. Node's built-in test runner. The judge uses bubblewrap, g++ and systemd scopes.

## Repository layout

```text
cf-reasoning-trainer/
  client/              React app (five pages and the debrief)
  server/reasoning/    LLM pipeline, runner, trust tiers, dataset import
  server/training/     planner, timer, lookahead, debrief
  migrations/          reviewed, additive SQL migrations (0000-0011)
  docs/                specs, taxonomy, evaluation and phase reports
  tests/               integration tests and sandbox fixtures
my-code-sheet/         the original practice-sheet app this project grew from (read-only)
```

## Roadmap

- [x] Codeforces catalog, profile and submission import
- [x] Deterministic daily planner and practice timer
- [x] Multi-stage analysis pipeline with spend gates (mock by default)
- [x] Dataset import with quarantined editorials
- [x] Sandboxed official-test judge and the machine-verified tier
- [x] Post-attempt debrief with private decisions
- [ ] **Paid pilot:** about 10 problems, then a 50-problem window (needs a provider and budget decision)
- [ ] Generated-test fallback for problems without complete official tests
- [ ] Reasoning-aware recommender, once at least 10 real machine-verified analyses exist

## Contributing

Issues and pull requests are welcome. Before opening a PR:
- Run `npm run check`, `npm test` and `npm run verify:files`.
- Add a migration for any schema change (`npm run db:generate`), and never edit an applied one.
- Never send tags, editorials or unlicensed statements to an analysis prompt.
- Keep paid calls behind the existing approval flow; tests must make no network calls.

Design notes live in [`docs/`](cf-reasoning-trainer/docs). [ARCHITECTURE.md](cf-reasoning-trainer/docs/ARCHITECTURE.md) and [VERIFICATION_SPEC.md](cf-reasoning-trainer/docs/VERIFICATION_SPEC.md) are good starting points.

## Data and licensing

- **Code:** MIT License, see [LICENSE](cf-reasoning-trainer/LICENSE). Reused code and third-party packages are listed in [NOTICE.md](cf-reasoning-trainer/NOTICE.md).
- **Problem data:** problems are © Codeforces. Statements and tests come from the Hugging Face dataset [`open-r1/codeforces`](https://huggingface.co/datasets/open-r1/codeforces), whose card lists CC-BY-4.0 and ODC-By. They are imported for personal use and never served to clients.
- **Submission data:** the skill-model priors and evaluation report are derived from the Hugging Face dataset [`denkCF/UsersCodeforcesSubmissionsEnd2024`](https://huggingface.co/datasets/denkCF/UsersCodeforcesSubmissionsEnd2024) (CC BY 4.0, anonymized handles).
- **Bring your own data.** This repository ships no raw dataset rows, only derived model parameters and reports. You download the data yourself with the commands in the operator guide.
