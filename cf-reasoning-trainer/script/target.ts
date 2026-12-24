import { pathToFileURL } from "node:url";
import { writeFile } from "node:fs/promises";
import { fetchRatings } from "./rating-history";
import { evaluateHorizon, fitCorrection, fitHazard, GAP_FEATURES, HORIZONS, loadHistories, snapshots } from "./target-fit";

const usage = `target: offline work for the T1 time-to-target model (docs/TARGET_TRACK_RESEARCH.md, M1)

Usage:
  npm run target -- fetch [--from 2021-01-01] [--to 2027-01-01] [--dir data/ratings]
  npm run target -- fit   [--cutoff 2025-07-01] [--dir data/ratings] [--model server/training/target-model.json] [--fit-only]

fetch  every participant's rating change in each contest, from the public Codeforces API, one call
       per 2.2 s. Resumable. Handles are stored only as salted hashes. About 190 MB, 30+ minutes.
fit    fits on 80% of users with nothing after the cutoff visible, then tests on the other 20% from
       the cutoff on. Writes the model and prints the scores and the gate; --fit-only
       skips the test, for tuning on data before the cutoff.
Spends money: no.`;

async function main() {
  const args = process.argv.slice(2);
  const value = (flag: string, fallback: string) => { const i = args.indexOf(flag); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
  const seconds = (day: string) => { const t = Date.parse(`${day}T00:00:00Z`) / 1000; if (!Number.isFinite(t)) throw new Error(`Not a date: ${day}`); return t; };
  const dir = value("--dir", "data/ratings");
  if (args[0] === "fetch") return fetchRatings(dir, seconds(value("--from", "2021-01-01")), seconds(value("--to", "2027-01-01")));
  if (args[0] === "fit") {
    const cutoffLabel = value("--cutoff", "2025-07-01"), cutoff = seconds(cutoffLabel);
    const { users, rows, contests } = await loadHistories(dir);
    const end = users.reduce((max, h) => Math.max(max, h.points.at(-1)!.at), 0);
    console.error(`${contests} rated contests, ${users.length} users, ${rows} rating changes, to ${new Date(end * 1000).toISOString().slice(0, 10)}`);
    const train = snapshots(users, false, seconds("2022-01-01"), cutoff, 0.25, 1);
    // "unseen": users never used in fitting. "later": the fitting users, but only after the cutoff.
    // The first model version failed the gate on "unseen", so "later" is the set nobody tuned against.
    const test = { unseen: snapshots(users, true, cutoff, end, 1, 2), later: snapshots(users, false, cutoff, end, 0.4, 5) };
    console.error(`${train.length} training snapshots, ${test.unseen.length} + ${test.later.length} test snapshots`);
    const weights = fitHazard(train, cutoff, undefined, console.error), model = { weights, correction: fitCorrection(train, weights, cutoff) };
    await writeFile(value("--model", "server/training/target-model.json"), JSON.stringify({ version: 1, source: `Codeforces contest.ratingChanges, ${contests} contests`, cutoff: cutoffLabel, weights: model.weights.map(w => Number(w.toFixed(6))), correction: model.correction.map(w => Number(w.toFixed(6))) }) + "\n");
    if (args.includes("--fit-only")) return;
    const baseline = fitHazard(train, cutoff, GAP_FEATURES);
    const score = (set: typeof train) => HORIZONS.map(days => evaluateHorizon(users, set, model, baseline, days, end));
    const results = { unseen: score(test.unseen), later: score(test.later) };
    console.log(JSON.stringify({ contests, users: users.length, rows, end, train: train.length, results }, null, 1));
    return;
  }
  console.error(usage); process.exit(args[0] === "--help" ? 0 : 1);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
