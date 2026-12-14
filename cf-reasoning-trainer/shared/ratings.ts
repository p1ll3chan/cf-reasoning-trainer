// Two rating ranges (C2, D33). Training (goals, daily picks, the catalog shown to
// students) covers beginners to grandmasters. The LLM reasoning pipeline is frozen
// (D8) at its original range and must not receive keys outside it.
export const TRAINING_RATING_RANGE = [800, 3500] as const;
export const REASONING_RATING_RANGE = [1200, 2000] as const;
export type RatingRange = readonly [number, number];
export function inRange(rating: number | null | undefined, [low, high]: RatingRange): rating is number {
  return rating !== null && rating !== undefined && rating >= low && rating <= high;
}
