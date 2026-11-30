// The debrief's concept weight box keeps the raw text while the user types and only
// clamps to 1-100 when the box loses focus, so a weight can be cleared and retyped.
const MIN = 1, MAX = 100;

/** While typing: keep the text; take it as the weight only when it is already a valid 1-100 integer. */
export function typedWeight(raw: string, current: number) {
  const value = Number(raw);
  const valid = raw.trim() !== "" && Number.isInteger(value) && value >= MIN && value <= MAX;
  return { draft: raw, weight: valid ? value : current };
}

/** On blur: round and clamp a number; anything else (empty, text) keeps the last valid weight. */
export function commitWeight(raw: string, current: number) {
  const value = Number(raw);
  if (raw.trim() === "" || !Number.isFinite(value)) return current;
  return Math.max(MIN, Math.min(MAX, Math.round(value)));
}
