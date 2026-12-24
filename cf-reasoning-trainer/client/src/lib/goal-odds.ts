// Wording for the goal page's estimate (T1).
/** Tenths, because the estimate isn't finer than that; the ends stay open. */
export function oddsText(chance: number): string {
  if (chance < 0.05) return "Fewer than 1 in 20";
  if (chance >= 0.9) return "About 9 in 10 or more";
  return `About ${Math.max(1, Math.round(chance * 10))} in 10`;
}
export function periodText(days: number): string { return days < 60 ? `${days} days` : `${Math.round(days / 30.4)} months`; }
