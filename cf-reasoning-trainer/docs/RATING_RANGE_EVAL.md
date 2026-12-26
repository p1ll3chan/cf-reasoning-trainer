# Likely rating range: does the 90-day band hold?

The rules in this section were written on 2026-12-26, before any result was computed.

**What it would show:** the range that 8 in 10 similar Codeforces users ended in 90 days later, among those who entered at least one rated contest in that time. One in ten ended below it and one in ten above.

**Method:** a table of past changes, grouped by rating, number of contests, contests in the last 90 days and change in the last 90 days. A group with under 400 examples uses a wider one. Data: the contest lists in docs/TARGET_MODEL_EVAL.md; nothing new is fetched. Fitted on 80% of users up to 2025-07-01. Tuning may only use data before that date (`tune`).

## The gate: every part, in both test groups (unseen users, and fitting users after the cutoff)
1. **Right overall:** 78% to 82% end inside, and 8% to 12% on each side.
2. **Right for each kind of user:** 75% to 85% end inside in every rating, experience, activity and trend group with 500 or more examples.
3. **Worth having:** it beats one range for everyone on the interval score, and the 95% interval of the gain, resampling whole people, stays above zero.

If any part fails, the band isn't shown.

## Results (2026-12-26): FAILED, narrowly
668,458 snapshots used for fitting, 184 groups. Run once with `npm run rating-range -- fit`, after a tuning run on data before the cutoff that passed and changed nothing.

| Part | Unseen (60,276) | Later (234,199) |
|---|---|---|
| 1. Inside / below / above | 80.9% / 9.0% / 10.2%, passes | 81.1% / 9.1% / 9.7%, passes |
| 2. Furthest group from 80% | 74.7% (rating 1900-2399), **fails** by 0.3 points | 75.4% (rating 2400+), passes |
| 3. Gain on the interval score (95% interval) | 196 (192 to 200), passes | 196 (193 to 198), passes |

By rating, share inside, unseen / later: under 1000 82.0 / 82.3; 1000-1199 80.6 / 80.9; 1200-1399 80.8 / 80.4; 1400-1599 79.7 / 80.2; 1600-1899 78.4 / 79.6; **1900-2399 74.7 / 75.7**; 2400+ too few / 75.4. The average width is 323 points.

- Above 1900 more people ended below the range than expected (14-15% instead of 10%), in both groups.
- Every group below 1900 is within 2.5 points of 80%. Showing the band only there is a new rule made after seeing the result, so it was the user's decision.
- **Decision (user, 2026-12-26):** show it to people rated under 1900 and to nobody else (`RANGE_SHOWN_BELOW = 1900` in `server/training/rating-range.ts`). The gate as written still failed; this exception hasn't been tested on fresh data.

## Limits
- It covers people who compete at least once in the 90 days. It doesn't know how much anyone practises, and it isn't a promise.
