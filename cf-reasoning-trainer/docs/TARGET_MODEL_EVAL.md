# T1 time-to-target model evaluation

From `npm run target -- fit`, 2026-12-24. The model estimates how often Codeforces users touch a target rating at least once within a number of days.

**Gate: FAILED at 364 days, passed at 30, 90 and 180.** The gate was fixed before the first evaluation. The model must beat the gap-only baseline (AUC and log loss) and the progress page's old straight line (AUC and Brier), and be calibrated: average gap at most 2 points, and at most 5 in any 10-point band with 500 or more snapshots. The estimate shown in the app is therefore limited to 180 days (`SHOWN_DAYS`). That limit was chosen after seeing these results.

## Data
- `contest.ratingChanges` for 684 rated contests, 2021 to 2026-12-22: 775,681 users, 8,626,214 rating changes. Every participant is included, also those who later quit.
- Handles are stored only as salted hashes, in `data/ratings` (gitignored).
- Snapshots are quarterly, of users with a rated contest in the last 180 days, each with one random round target up to 800 points above.
- Fitted on 418,255 snapshots of 80% of users, with nothing after 2025-07-01 visible.

## Unseen users, after the cutoff
| Days | Snapshots | Reached | AUC: model / baseline / line | Log loss: model / baseline | Average gap | Worst band | Passed |
|---|---|---|---|---|---|---|---|
| 30 | 184,813 | 0.026 | 0.930 / 0.866 / 0.825 | 0.0772 / 0.0946 | 0.3 pts | 2.4 pts | yes |
| 90 | 157,732 | 0.056 | 0.893 / 0.836 / 0.725 | 0.1487 / 0.1733 | 0.3 pts | 3.9 pts | yes |
| 180 | 130,098 | 0.084 | 0.870 / 0.816 / 0.666 | 0.2080 / 0.2363 | 0.6 pts | 4.9 pts | yes |
| 364 | 66,284 | 0.114 | 0.847 / 0.791 / 0.608 | 0.2666 / 0.2986 | 1.7 pts | 5.9 pts | **no** |

At 364 days the 60-70% band predicted 64.4% and saw 70.2% (699 snapshots). The estimate was too low there.

## Fitting users, after the cutoff
Users seen in fitting, but only outcomes from after the cutoff.

| Days | Snapshots | Reached | AUC: model / baseline / line | Log loss: model / baseline | Average gap | Worst band | Passed |
|---|---|---|---|---|---|---|---|
| 30 | 288,406 | 0.026 | 0.932 / 0.866 / 0.824 | 0.0765 / 0.0950 | 0.3 pts | 2.6 pts | yes |
| 90 | 245,961 | 0.055 | 0.897 / 0.840 / 0.724 | 0.1459 / 0.1715 | 0.3 pts | 2.1 pts | yes |
| 180 | 203,011 | 0.082 | 0.875 / 0.822 / 0.667 | 0.2019 / 0.2307 | 0.8 pts | 1.9 pts | yes |
| 364 | 103,084 | 0.113 | 0.846 / 0.795 / 0.612 | 0.2661 / 0.2960 | 1.7 pts | 4.2 pts | yes |

## How the model got here
The first version failed the same gate at 180 days on the unseen users (60-70% band: 64.8% predicted, 58.6% seen). It was too optimistic about accounts with 3 to 5 contests and people who had stopped competing. The fix used only data before the cutoff. So the first table is a second look at that group; the second table had not been looked at before.

## Limits
- It describes what similar users did. It doesn't know how much anyone practises and can't say what more practice would change.
- Bands above 80% hold few snapshots and run optimistic, so the app never shows more than "about 9 in 10 or more".
- People idle for over a month are a small share of the high estimates, but those estimates are too high.
- Users who first appear with a rating are treated as having at least six contests, because contests before 2021 are missing.
- The scores cover all Codeforces users, not one club.
