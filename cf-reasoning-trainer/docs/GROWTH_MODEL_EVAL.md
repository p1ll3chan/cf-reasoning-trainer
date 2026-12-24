# T2 growth model: which practice goes with faster rating growth

Status: **failed the gate, 2026-12-24.** Part 1 failed: how much people practise improves the predictions, but the mix of practice doesn't reliably. Parts 2 and 3 passed. The planner stays as it is. The rules below were fixed before the data was downloaded and have not been changed.

**What it can answer:** which practice faster improvers did, compared with people who started at the same level. **What it can't:** that the practice caused the growth. More motivated people practise more and improve more. Only the randomized comparison (T4) can settle that.

## Who is in the study

- Drawn at random from the full Codeforces contest lists (775,681 users), so people who quit or got stuck can be picked. The denkCF dataset is not used.
- A user counts at a snapshot when rated 800 to 1899, with at least 6 rated contests and one in the last 180 days. Six contests skips the boost new accounts get.
- Snapshots every 90 days from 2023-01-01. 272,000 users qualify at one or more.
- Only about 35% of snapshots are followed by a contest in the outcome period. So the sample has two random groups: 75% with a measurable rating change and 25% without. Each is weighted back to its true share when all users are described.

## What is measured

- **Practice period:** the 90 days after the snapshot. **Outcome:** the rating after the last contest in the following 90 days, minus the rating at the snapshot. Practice comes before the outcome, so a good result can't inflate the practice that "led" to it.
- **Starting point (model A):** rating, recent trend, contests so far, days since the last contest, and practice in the 90 days before the snapshot.
- **Amount (model B = A + amount):** distinct problems tried outside contests, active days, contests entered, virtual contests.
- **Mix (model C = B + mix):** share of problems below the user's rating, 0-199 above, 200-399 above, and 400 or more above; share solved; problems finished after a contest they were in; number of topics.

## The test, fixed in advance

Fitted on 80% of users, using only outcomes that ended before 2025-07-01. Tested on the other 20% of users after that date ("unseen"), and on the fitting users after that date ("later").

1. **Practice matters:** B has a lower average squared error than A, and C lower than B, in both test groups. The 95% interval of the improvement, resampling whole users, must stay above zero.
2. **Better than simple guesses:** C beats "no change", the average change, and the straight-line trend.
3. **Safe to use for planning:** a practice habit may guide the planner only if moving from the 25th to the 75th percentile goes with at least 10 rating points, and comparing each user with themselves over time gives the same direction with a 95% interval that excludes zero.

Details, also fixed before any result was seen:
- The models are plain linear regressions. Amounts enter as logarithms, because the tenth problem should matter more than the hundredth.
- The shares are compared with problems 0-199 above the user's rating, which is the group left out of the model.
- Part 3 uses all users and periods, since it estimates sizes and doesn't make predictions. Problems tried and active days rise together, so they are also checked as one combined habit. It makes eleven checks at once, so one passing by luck is possible; the 10-point minimum is there to limit that.
- The model code was written while the download ran and tested only on made-up data. The command refuses to run on a partial download.

If a part fails, it's reported as failed. If only part 1 or 2 passes, the planner stays as it is.

## Can it see an effect?

Rating changes over a snapshot vary a lot: standard deviation about 150 points. With 6,000 users there are about 12,700 measurable changes, 2,900 of the users having two or more. That gives a rough standard error of 1.5 to 2 points for a typical difference in one habit, before allowing for habits that go together. Effects under about 5 points can't be told from noise.

## Results (2026-12-24)

6,000 users, 3,840,926 submissions, none missing. 12,662 measurable rating changes from 4,500 users; 6,100 used for fitting.

**Part 1: failed.** Drop in average squared error, with 95% intervals:

| Step | Unseen (635 changes, 339 users) | Later (2,458 changes, 1,314 users) |
|---|---|---|
| Adding amount (A to B) | 943 (2 to 1,872), passes | 1,053 (529 to 1,556), passes |
| Adding mix (B to C) | 314 (-636 to 1,224), **fails** | 330 (-92 to 766), **fails** |

**Part 2: passed.** Typical error (RMSE) in rating points:

| Prediction | Unseen | Later |
|---|---|---|
| No change | 157.7 | 165.4 |
| Average change | 148.3 | 153.5 |
| Trend line | 766.5 | 669.6 |
| A, starting point | 141.5 | 150.0 |
| B, plus amount | 138.1 | 146.4 |
| C, plus mix | 137.0 | 145.3 |

The trend line is a very weak rival here, so the average change is the comparison that counts. Even model C is typically off by about 140 points, so it can't predict one student's growth usefully.

**Part 3: passed**, since at least one habit qualifies. Points that go with moving from the 25th to the 75th percentile:

| Habit | From, to | Across users | Within a user (95% interval) | Pass |
|---|---|---|---|---|
| Problems and active days together | 2 to 45 problems, 1 to 23 days | 61.8 | 24.5 (8.1 to 40.8) | yes |
| Problems tried | 2 to 45 | 100.1 | 46.4 (18.8 to 72.1) | yes |
| Active days | 1 to 23 | -38.3 | -22.0 (-49.9 to 5.9) | no |
| Contests | 1 to 8 | 49.1 | 26.8 (19.8 to 33.1) | yes |
| Virtual contests | 0 to 1 | 6.0 | 0.7 (-2.3 to 3.8) | no |
| Share below own rating | 15% to 65% | -10.6 | -5.8 (-13.0 to 1.0) | no |
| Share 200-399 above | 0% to 27% | 13.3 | 6.8 (2.6 to 10.9) | yes |
| Share 400+ above | 0% to 25% | 26.6 | 10.8 (6.7 to 15.0) | yes |
| Share solved | 83% to 100% | 1.2 | -0.5 (-2.8 to 1.9) | no |
| Finished after a contest | 0 to 6 | -15.8 | 0.9 (-8.0 to 10.2) | no |
| Topics | 4 to 20 | -0.4 | 2.1 (-11.4 to 15.8) | no |

- Problems and active days rise together, so read the combined row, not the two separate ones.
- The within-user sizes are about half or less of the across-user sizes. Much of the gap between people is about who they are, not what they practised.
- The share of harder problems qualifies in part 3, but part 1 is what tests whether mix helps on data the model hasn't seen, and it didn't clear that. Treat it as an idea for T4 to test, not a rule for the planner.
- None of this shows that practice caused the growth.

**Who kept competing.** Share with a contest in the outcome period, weighted: 15% after no practice problems, 40% after 1-9, 58% after 10-29, 71% after 30-99, 79% after 100 or more. This wasn't part of the gate, and people who plan to compete also practise more.
