# Reaching a target rating by a deadline: research and plan

Status: research and proposal, 2026-12-24. T1 (M1) is built and tested: docs/TARGET_MODEL_EVAL.md. The rest is not built. Decisions T-D1 to T-D6 at the end need the user's answer before any phase starts.

## The question

A student sets a target rating and a deadline. Does the daily plan give them the track of problems most likely to get them there in time, and can we show it?

That splits into four questions, each needing its own model or measurement:

1. **Where are they now?** Skill per topic. *We have this* (C2 skill model).
2. **How fast do people like them improve, and is the target reachable by the deadline?** *We don't have this.* The progress page draws a straight line through recent contests, which ignores practice and the deadline.
3. **Which problems, in which order, raise the rating fastest?** *Partly.* The planner aims each problem at a 40–70% chance and favours weak topics, but the target only caps how high it goes, and the deadline only stops plans after that day (`server/training/planner.ts`).
4. **Does following the plan actually raise ratings faster?** *Unmeasured.* AUC 0.80 says the model predicts solves well, not that its picks help.

## What the research says

No published study takes a Codeforces profile, plans the problems and shows that the plan raises the rating. The pieces exist separately.

| Need | Main work | What we take from it |
|---|---|---|
| Skill estimate | Pelánek, [Elo in adaptive educational systems](https://www.fi.muni.cz/~xpelanek/publications/CAE-elo.pdf) (2016); [time-decay variant](https://www.fi.muni.cz/~xpelanek/publications/decay-elo.pdf); [Elo bias study](https://pmc.ncbi.nlm.nih.gov/articles/PMC12784335) | Our model is the recommended kind. Add forgetting for topics not practised in months. |
| Richer student state | [Deep knowledge tracing for online judges](https://ebooks.iospress.nl/DOI/10.3233/FAIA220283) (2022); [PERS](https://arxiv.org/pdf/2403.14638) (2024) | Needs far more data per student than a club produces. Not now. |
| Ordering topics | [DRLP](https://www.researchgate.net/publication/366609644_Learning_Style_Integrated_Deep_Reinforcement_Learning_Framework_for_Programming_Problem_Recommendation_in_Online_Judge_System); [set-to-sequence paths (AAAI)](https://ojs.aaai.org/index.php/AAAI/article/download/25630/25402); [UniER benchmark](https://arxiv.org/pdf/2605.16750) | The common, cheap part is a **prerequisite graph** so a path never skips a needed topic. |
| Difficulty | [85% rule](https://pmc.ncbi.nlm.nih.gov/articles/PMC6831579) (2019); [easier practice can be more efficient](https://communities.springernature.com/posts/easier-practice-can-be-more-efficient) | Evidence leans toward higher success rates than our 40–70% band. Our band is on a different scale, so this must be tested, not assumed. |
| Learning a sequencing policy from logs | [Question sequencing with offline RL (EDM 2022)](https://educationaldatamining.org/edm2022/proceedings/2022.EDM-long-papers.4/index.html); ["Where's the Reward?"](https://link.springer.com/article/10.1007/s40593-019-00187-x) (2019) | Possible, but results are mostly offline or simulated, and learned policies are over-optimistic where the logs are thin. Do the simple models first. |
| Rating growth on Codeforces | [Consistent participation and ratings](https://arxiv.org/html/2508.00772v1) (2025); community notes on [rank vs problems solved](https://codeforces.com/blog/entry/79172) | Only correlations. Rating moves only in rated contests, and contest speed on the early problems matters a lot. |

## Facts that shape the design

- **Production plans with the rules today.** The live server runs `RECOMMENDER=rules`: daily problems come from the rule planner, and the skill model is used only for the dashboard's topic view. Switching to `skill` or `split` is a one-line setting, and it should be a decision of its own.
- **Rating changes only in rated contests.** Practice raises skill; skill shows up as rating only through contests. A plan toward a target must include contests, and a deadline with no rated contests before it cannot be met by practice alone.
- **Speed counts.** Codeforces scores early solves heavily. Our timer already records thinking and implementation time; the skill model ignores it.
- **The local public dataset can't be used for time to target (checked 2026-12-24).** `data/denkcf/users.zip` holds only people who succeeded and stayed. All 14,956 rated users were still active in November 2024, and 98% of them ended at 1200 or higher. In one full contest from the Codeforces API (2043, December 2024, 15,332 participants), 58.5% were below 1200 afterwards. In the dataset, 83% of users seen at 800-899 reach 1200 within 12 months, and 64% of those at 1000-1099 reach 1400. Anyone who quit or got stuck is missing, so these rates are too high, and a holdout from the same data would not reveal it.
- **An unbiased source exists.** The Codeforces API method `contest.ratingChanges` lists every rated participant of a contest, including those who later quit. It has ratings and contest dates but no practice history.
- **Selection bias, and confounding.** Students who practise more are also more motivated. Observational data shows what goes with growth, not what causes it. Only a randomized comparison answers question 4.

## Proposed models

### M1. Time to target (feasibility)
For users at rating R, how long until they first reach rating T, given how much they practise?
- **Data:** full participant lists from `contest.ratingChanges`, 2021 to 2026 (784 finished contests, some unrated; about 190 MB compressed). Not the local dataset, for the reason above.
- **Model:** discrete-time survival (hazard) model on monthly steps. Inputs: current rating, the gap to the target, contests so far, recent contests per month and recent trend. Practice hours are not an input, because this source doesn't have them. Output: the chance of reaching T by the deadline and the median time.
- **Use:** on goal setup and the dashboard, in the form "Of Codeforces users at your rating who compete about as often, N in 10 reached 1600 within 3 months." It describes similar people. It must not promise that more hours would change the odds; that is a causal claim this data can't support.
- **Check:** calibration on held-out users (predicted 60% → about 60% made it), against a baseline that uses only the rating gap, and against the straight line now on the progress page. Test users are unseen in fitting, and tested on a later period.

### M2. Growth from practice
How does next month's rating change depend on what was practised?
- **Model:** a panel regression with a per-user effect, or gradient-boosted trees, on monthly windows. Features: problems tried, their difficulty relative to the user (the chance band they fall in), topic spread, share of weak topics, contests entered, solve speed and current rating.
- **Use:** score a proposed month of practice by its expected rating gain, and so choose between plans. It also tests the 40–70% band against easier and harder mixes in the data.
- **Data problem:** the local dataset has practice history but only for successful users. M2 needs a random sample of users drawn from the contest lists, with their submissions fetched from the API.
- **Check:** back-test 30- and 90-day rating change against a persistence baseline (no change) and the straight-line trend now on the progress page. Within-user comparisons limit the motivation confound but don't remove it.

### M3. Deadline-aware planner
Turn the daily planner from "next problem at the right difficulty" into "the best plan for reaching T by D".
- **Method:** re-plan each day with M2 as a simulator (model-predictive control). Try a few candidate mixes for the coming weeks (difficulty band, topic order, volume, contests to enter), keep the one with the highest expected rating at D, and assign today's part of it.
- **Topic order:** a hand-written prerequisite graph of Codeforces tags (for example, binary search before "binary search the answer"; DFS before trees and DP on trees). Weak topics are trained only once their prerequisites are solid.
- **Contests:** schedule upcoming rated contests from `cf_contests` into the plan.
- **Forgetting:** a time-decay term so topics left alone for months drift back toward the prior.
- **Honesty:** when M1 says the target is out of reach, say so, and plan toward the best reachable milestone.

### M4. A learned policy (later, only if the data supports it)
Offline reinforcement learning on our own logs once there are thousands of student-weeks. Off-policy evaluation must beat M3 before any student sees it.

## How we would know it works

1. **Prediction quality:** AUC and log loss for solves (we have this, overall and per handle), plus calibration and back-tests for M1 and M2.
2. **Plan quality offline:** simulate students with the fitted models and compare planners on the share who reach their target by the deadline. Useful for catching bad designs; it can't prove benefit, because the simulator is built on the same assumptions.
3. **A randomized comparison in real clubs (the real proof):** the server already has `RECOMMENDER=split`, a stable 50/50 split between the rule planner and the skill planner. Extend it to M3 against the current planner.
   - **Primary outcome:** rating gain by the deadline, and the share who reach their target.
   - **Early signals:** practice days, solves in band, time to solve.
   - **Size:** rating changes are noisy, so one club of 30 for a term will most likely not show a difference; several clubs over a term, or a whole year, will. We compute the needed size from M2's variance before starting.
   - **Ethics:** both arms get a sensible plan; students see what their plan is based on; club privacy rules stay as they are.

## Phases

| Phase | Builds | Cost |
|---|---|---|
| T1 | M1 time-to-target model from the API contest lists; offline report; feasibility message on goal setup | Local compute only |
| T2 | M2 growth model and back-test; tests the difficulty band | Local compute only |
| T3 | Prerequisite graph, forgetting term, contest scheduling; M3 planner behind a flag; offline simulation against the current planner | Local compute only |
| T4 | Randomized pilot comparison in real clubs | Needs clubs to agree; no AI spend |
| T5 | M4 learned policy, only if T4 data is large enough | Later decision |

No phase needs paid AI, a new service or new dependencies beyond what the skill script already uses. T1 needs the contest lists above and T2 a random sample of users' submissions, both from the public Codeforces API.

## Decisions needed

- **T-D1:** Start with T1, the feasibility model, or go straight to T3, the planner change?
- **T-D2:** May the dashboard tell a student their target is unlikely by the deadline and suggest a closer one? (It's honest, but it can discourage.)
- **T-D3:** Should the plan include rated contests and tell students which ones to enter?
- **T-D4:** For T4, which clubs, for how long, and is a 50/50 randomized split between planners acceptable to them?
- **T-D5:** Who writes or reviews the prerequisite graph of topics: a mentor, or a draft from me for a mentor to check?
- **T-D6:** Until M3 exists, should production switch from the rule planner to the skill planner (`RECOMMENDER=skill`), or to the 50/50 split so the comparison starts collecting data now?
