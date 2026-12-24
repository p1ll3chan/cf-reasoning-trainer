// Scores shared by the dataset evaluation (skill.ts) and the per-handle check (skill-handle.ts).

/** AUC by rank (ties averaged). */
export function auc(scores: Float64Array, labels: Uint8Array): number {
  const order = Array.from(scores.keys()).sort((a, b) => scores[a] - scores[b]);
  let positives = 0, rankSum = 0;
  for (let i = 0; i < order.length;) {
    let j = i; while (j + 1 < order.length && scores[order[j + 1]] === scores[order[i]]) j++;
    const rank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (labels[order[k]]) { positives++; rankSum += rank; }
    i = j + 1;
  }
  const negatives = order.length - positives;
  return positives && negatives ? (rankSum - positives * (positives + 1) / 2) / (positives * negatives) : NaN;
}
export function logLoss(scores: Float64Array, labels: Uint8Array): number {
  let sum = 0;
  for (let i = 0; i < scores.length; i++) { const p = Math.min(1 - 1e-9, Math.max(1e-9, scores[i])); sum -= labels[i] ? Math.log(p) : Math.log(1 - p); }
  return sum / scores.length;
}
