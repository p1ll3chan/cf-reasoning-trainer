# Solve-chance check: does our formula match real contests?

Status: **failed the gate, 2026-12-26.** The current formula is wrong, but so is the skill estimate it's given, so a new curve alone doesn't fix it. The formula stays, and `RECOMMENDER=skill` should stay off. The rules below were written before any result was computed and haven't been changed.

**Why:** the skill picker turns "your skill minus the problem's rating" into a chance with the standard Codeforces formula, which gives 50% at a gap of zero. Another project (Codeforces Skill Coach) reports 59% in real contests. If that holds for our students, a problem we call 50% is easier than we say.

**What it can answer:** how often people at a given level solve a given problem in a rated contest. **What it can't:** which difficulty makes someone improve fastest, or the chance at home with no clock. That needs the T4 trial.

**Where it's used:** `RECOMMENDER=skill`, which is off in production. The live site picks by rating band and shows no chance. So the live picks are described here but aren't part of the pass rules.

## Data
- The 6,000 people and submissions already downloaded for T2 (docs/GROWTH_MODEL_EVAL.md). Nothing new is fetched.
- One row per person, rated contest and problem. Contests from 2023-01-01 in which the person was rated and submitted at least once as an official contestant.
- Problems are those the Codeforces catalog lists under that contest with a rating. A problem shared by two divisions is listed under one of them, so it's left out for the other.
- Solved means accepted during the contest. A problem not attempted counts as not solved: the contest offered it to everyone.
- The rating is the one held before the contest, 800 to 1899. A person's first six rated contests are skipped, because new accounts get a boost.

## What is compared
- **Current:** `1 / (1 + 10^(-gap/400))`.
- **Refit:** `1 / (1 + e^-(a + b*gap/400))`, with a and b fitted on 80% of people and contests before 2025-07-01.
- Each is scored with two gaps: the plain rating, and the skill picker's own estimate (rating, personal residual and topic offsets), built from only what was submitted before the contest. **The gate uses the skill gap**, since that's what the picker uses.
- Test groups: the other 20% of people from that date ("unseen"), and the fitting people from that date ("later").

## The gate, all parts in both test groups
1. **Better:** the refit has lower log loss, and the 95% interval of the improvement, resampling whole people, stays above zero.
2. **Accurate where we pick:** in each 100-point gap group from -200 to +200, the refit's average chance is within 5 percentage points of what happened.
3. **Accurate at every level:** the same 5-point limit for ratings 800-1099, 1100-1299, 1300-1599 and 1600-1899, over gaps from -200 to +200.
4. **Worth changing:** over those gaps the current formula is off by at least 5 points on average (weighting the four gap groups equally).

If it passes, the skill picker's formula may be replaced, with the user's approval. If any part fails, it stays. The live picker's difficulty is a separate decision either way.

Changed after the rules and before any result: people rated before the contest lists start begin at that rating instead of 800, and the fitting step takes smaller steps when a full one overshoots.

## Results (2026-12-26)
6,000 people, 652,204 rows (person, contest, problem), 356,398 used for fitting. `npm run solve-chance -- fit` prints everything.

| Part, on the skill gap | Unseen (40,364 rows, 567 people) | Later (156,522 rows, 2,174 people) |
|---|---|---|
| 1. Better: drop in log loss (95% interval) | 0.149 (0.117 to 0.187), passes | 0.124 (0.111 to 0.138), passes |
| 2. Accurate where we pick: largest miss | 6.3 points, **fails** | 3.0 points, passes |
| 3. Accurate at every level: largest miss | 6.5 points, **fails** | 8.0 points, **fails** |
| 4. Worth changing: current formula's average miss | 9.3 points, passes | 8.4 points, passes |

**The skill estimate is the bigger problem.** Log loss of the chance, lower is better:

| Chance from | Unseen | Later |
|---|---|---|
| Rating, current formula | 0.2322 | 0.2312 |
| Rating, refit | 0.2206 | 0.2191 |
| Skill, current formula | 0.5640 | 0.5287 |
| Skill, refit | 0.4155 | 0.4049 |

**Rating only, for information.** The refit is `a = 0.469, b = 2.867`. It's much closer than the current formula but misses the 5-point limit too, by up to 7.1 points.

| Rating minus problem | Solved, unseen | Current formula | Refit |
|---|---|---|---|
| -200 to -101 | 39% | 30% | 35% |
| -100 to -1 | 56% | 43% | 53% |
| 0 to 99 | 77% | 57% | 70% |
| 100 to 199 | 84% | 70% | 82% |

**The live rules picker, for information.** How often people solved contest problems at the difficulty it chooses: growth picks (their rating rounded down to 100) 77% unseen and 75% later; speed picks (100 lower) 84% and 86%.

## Why the skill estimate does worse (looked at after the result, so not part of the gate)
- It moves far from the rating: by more than about 360 points for half of the unseen rows, and by more than 800 for about a tenth.
- Ranking who solves what (AUC, unseen): rating 0.969, skill 0.886.
- Using only part of the personal adjustment never helped: 0% was best, and every step up made it worse or no better. Without personal learning, the topic priors alone score 0.968.
- Likely cause: the model was tuned on problems people chose to submit to, which are solved about 92% of the time at any gap. On that data the gap barely matters, so it takes a large move in rating points to explain a result. Those points are then read on the Codeforces scale, where they mean much more.
- This doesn't contradict docs/SKILL_MODEL_EVAL.md, which asks a different question: will someone solve a problem they chose to submit to?

## What this means
- Don't switch on `RECOMMENDER=skill` or `split` with this model.
- The topic numbers students saw used the same estimate, and so did the difficulty of the ten-problem sets on Progress. Both could be hundreds of points off. Changed as described below.
- At home there is no clock, so real chances there are probably higher than in contests.

## The topic numbers that replaced it (2026-12-26, chosen after the gate)
- **Level = rating + 0.09 × topic offset** (`topicLevel` in `server/training/skill-model.ts`). The offset is the model's topic prior plus the student's own topic history. The personal total is left out.
- **Where 0.09 comes from:** a regression on the fitting rows only (before 2025-07-01), with the rating gap, the prior and the student's own offset. The weights were 0.082 and 0.089.
- **Result, log loss after a refit:** unseen 0.2205 against 0.2206 for the rating alone; later 0.2190 against 0.2191. So topic history helps very slightly. The numbers are now about as good as the rating, not better in a way anyone would notice.
- The order of weak topics is unchanged, because both numbers sort by the same offset. That order has only this weak support.
- An unrated student starts at 800, however strong they are. The study has rated people only, so it can't say better.
