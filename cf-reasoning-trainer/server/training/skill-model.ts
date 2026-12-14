// Phase C2 skill model. One attempt is one student on one problem (R13): it is
// dated by its first counted submission and solved if an OK arrives within
// SOLVE_WINDOW_DAYS of that. Probabilities use the Codeforces/Elo scale, on
// which a student whose rating equals the problem rating solves it half the time.

export const SOLVE_WINDOW_DAYS = 30;
/** Verdicts that say nothing about whether the student could solve the problem. */
export const IGNORED_VERDICTS = new Set(["COMPILATION_ERROR", "SKIPPED", "TESTING", ""]);

export type Submission = { problemKey: string; verdict: string; at: number /* unix seconds */; rating: number | null; problemRating: number | null };
export type Attempt = { problemKey: string; at: number; solved: boolean; rating: number | null; problemRating: number | null };

/** Collapse one student's submissions (any order) into attempts, oldest first. */
export function toAttempts(submissions: Submission[]): Attempt[] {
  const byProblem = new Map<string, Submission[]>();
  for (const item of submissions) {
    if (IGNORED_VERDICTS.has(item.verdict)) continue;
    const list = byProblem.get(item.problemKey);
    if (list) list.push(item); else byProblem.set(item.problemKey, [item]);
  }
  const attempts: Attempt[] = [];
  for (const [problemKey, list] of byProblem) {
    list.sort((a, b) => a.at - b.at);
    const first = list[0];
    const deadline = first.at + SOLVE_WINDOW_DAYS * 86_400;
    const solved = list.some(item => item.verdict === "OK" && item.at <= deadline);
    attempts.push({ problemKey, at: first.at, solved, rating: first.rating, problemRating: first.problemRating ?? list.find(i => i.problemRating !== null)?.problemRating ?? null });
  }
  return attempts.sort((a, b) => a.at - b.at || a.problemKey.localeCompare(b.problemKey));
}

/** P(solve) for skill `theta` against difficulty `b`, both on the Codeforces rating scale. */
export function eloProbability(theta: number, b: number): number {
  return 1 / (1 + Math.pow(10, (b - theta) / 400));
}
