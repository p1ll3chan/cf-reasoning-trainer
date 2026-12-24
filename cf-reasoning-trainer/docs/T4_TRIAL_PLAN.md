# T4 trial plan: does a change to the plan change what students do?

Status: **proposed, 2026-12-24. Nothing is built and no student is enrolled.** Decisions T4-D1 to T4-D4 at the end need the user's answer.

## In short

- **A club can't prove a rating gain.** Detecting 25 points over six months needs about 1,900 students. Sixty enrolled students could only show a gap of about 140 points.
- **A club can show whether a planner change alters weekly practice.** With 30 students over 12 weeks, each compared with themselves, we could detect about one extra contest a month.
- **Recommended test:** today's plan against the same plan with one suitable contest a week added.
- **Not recommended:** the rule planner against the skill planner. They pick problems of almost the same difficulty, so a small trial would most likely find nothing.

## What the numbers say

Measured on the T1 and T2 data (docs/GROWTH_MODEL_EVAL.md), using users like an active club student: rated 800-1899, at least 3 contests, one in the last 180 days, and 10 or more practice problems in the last 90 days. All sizes are for an 80% chance of detecting a real effect at the 5% level.

### Rating as the outcome: two groups of students

About 57% of such users have a contest late enough to measure a rating change. After adjusting for the starting point, changes still vary by 125 points (90 days), 149 (180 days) and 179 (365 days).

| Real difference | Students to enrol, 90 days | 180 days | 365 days |
|---|---|---|---|
| 10 points | 8,600 | 12,200 | 17,700 |
| 25 points | 1,400 | 1,900 | 2,800 |
| 40 points | 540 | 760 | 1,100 |
| 60 points | 240 | 340 | 490 |

A longer trial needs more students, because ratings drift apart faster than the adjustment can explain. For scale, T2's largest within-user signals were about 25 points, and those were for large changes in habit.

### Weekly practice as the outcome: each student compared with themselves

Each student switches between the two plans in random two-week blocks. The smallest detectable change comes from assigning fake blocks at random to 708 real histories, 4,000 times.

| Students | Weeks | Contests a week (normally 0.6 over 12 weeks, 0.5 over 24) | Active days a week (normally 1.6 and 1.3) |
|---|---|---|---|
| 15 | 12 | 0.32 | 0.57 |
| **30** | **12** | **0.23** | **0.41** |
| 60 | 12 | 0.17 | 0.29 |
| 15 | 24 | 0.21 | 0.39 |
| 30 | 24 | 0.15 | 0.28 |

These are Codeforces users in general, not our students, so the real numbers may differ.

## Which change to test

| Option | For | Against |
|---|---|---|
| **A. Add a weekly contest to the plan (recommended)** | Contests were a clear T2 signal (+27 points within a user, 8 against 1 in 90 days). Rating only moves in contests. The outcome is easy to measure. | Needs a small build. |
| B. Rule planner against skill planner | Already built (`RECOMMENDER=split`). | For growth, speed and weakness problems the skill planner aims 35 above, 147 below and 34 below the student's skill. The rule planner lands in nearly the same places. They differ mainly in topic. |
| C. More problems 400+ above the student's rating | T2 part 3 signal (+11). | T2's mix result failed its gate. Hard problems may put students off. |

Option A asks students to do more, so it could also crowd out daily problems. That's why active days are a safety check below.

## Design

- **Two plans.** *Usual:* today's planner, unchanged. *Contest:* the same planner, plus one upcoming rated contest the student is eligible for each week, shown with the plan. The student can skip it without any penalty.
- **Switching.** 12 weeks, six two-week blocks, in three pairs. Each pair holds one block of each plan, in a random order fixed at enrolment.
- **Who.** Students who opt in, have a connected Codeforces handle, a goal ending after the trial, and a rated contest or practice in the last 30 days.
- **Start rule.** Start only with 30 or more students enrolled. With 15 to 29, run 24 weeks instead. Below 15, don't run it.

### Outcomes, fixed now

1. **Primary:** contests entered per week, rated or virtual, from Codeforces.
2. **Safety check:** days per week with practice on Codeforces.
3. **Described only:** problems tried, contests offered against entered, and who dropped out.

Problems *solved* is not an outcome, because an easier plan would raise it without more learning. Rating is not compared, because every student gets both plans and a rating carries over from one block to the next.

### Decision rule

- Every enrolled student counts in the plan they were assigned, whether or not they opened it. Students who withdraw count up to that day.
- The comparison is the average difference within block pairs, with a randomization test and a 95% interval from resampling students.
- **Adopt the contest plan** only if the primary interval is above zero **and** the interval for active days stays above -0.5 days a week.
- Otherwise keep today's plan. One analysis, at the end; no looking at results early.

**What a pass would mean:** adding contests to the plan makes students enter more of them. **What it wouldn't mean:** that their ratings rise. That link would still rest on T2, which shows association only.

## Students and privacy

- **Opt-in, in plain words:** what changes, that it's random, what is recorded, and that leaving is one click with no effect on the rest of the site.
- Mentors can't see who enrolled, which plan a student is on, or their results. Nothing goes on a club route.
- Reports give totals only, never handles or names.
- If this will be published or run as university research, ask the faculty lead whether ethics approval is needed **before** enrolling anyone.

## What has to be built

1. **Migration `0021`:** `trial_enrolments` (user, consent time, start day, withdrawn time) and `trial_blocks` (user, block, plan, start day). Both are deleted with the account.
   The existing `training_assignments.strategy` column can't be used for this: problems carried over from an earlier day are saved as `rules` whichever planner is active.
2. **Contest suggestion:** pick an upcoming rated contest for the student's division, from `cf_contests`. Check first that upcoming contests are synced often enough.
3. **Opt-in and leave** on the goal page, and the contest card on the plan. Follow DESIGN.md.
4. **`npm run trial -- power | report`:** the sizing above as a repeatable command, and one report. The report refuses to run before the trial ends.
5. **Tests:** balanced blocks, usual plan unchanged for everyone else, nothing exposed on club routes, withdrawal, and a report that finds a made-up effect and finds none when there is none.

No paid AI, new service or new dependency.

Phases: **T4.1** build and test on made-up students. **T4.2** a two-week trial run with 3 to 5 volunteers to find problems; their data is not used. **T4.3** enrol and run. **T4.4** analyse, report and decide. Each needs its own go-ahead, and T4.1 needs a separate OK to deploy.

## If you want rating proof later

It needs hundreds to thousands of students, so many clubs over several terms. A random group would get today's plan and the other the changed plan, with rating at six months as the outcome. The enrolment and reporting built here could be reused.

## Decisions needed

- **T4-D1:** Test the weekly contest (A, recommended), the two existing planners (B), or harder problems (C)? A also answers T-D3, whether the plan may suggest contests.
- **T4-D2:** Roughly how many students would opt in? This decides 12 weeks, 24 weeks, or not running it.
- **T4-D3:** When should it start? It should avoid exams and holidays, since those would swamp the effect.
- **T4-D4:** Is this only for improving the site, or also for a paper or project report? The second may need ethics approval first.
