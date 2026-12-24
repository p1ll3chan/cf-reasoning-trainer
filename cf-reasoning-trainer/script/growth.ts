import { pathToFileURL } from "node:url";
import { evaluate, loadStudy } from "./growth-fit";
import { fetchPractice } from "./practice-history";
import { loadHistories } from "./target-fit";

const usage = `growth: offline work for the T2 growth model (docs/GROWTH_MODEL_EVAL.md)

Usage:
  npm run growth -- fetch [--users 6000] [--ratings data/ratings] [--dir data/practice]
  npm run growth -- fit   [--users 6000] [--cutoff 2025-07-01] [--catalog data/cf-problemset.json]

fetch  the public submission history of a random sample of users from the contest lists that
       "npm run target -- fetch" saved. One Codeforces API call per 2.2 s, resumable, about 250 MB and
       4 hours for 6000 users. Handles are held in memory only; files are named by salted hash.
fit    fits on outcomes before the cutoff, scores both test groups and prints the results as JSON.
Spends money: no.`;

async function main() {
  const args = process.argv.slice(2);
  const value = (flag: string, fallback: string) => { const i = args.indexOf(flag); return i >= 0 && args[i + 1] ? args[i + 1] : fallback; };
  if (args[0] === "fetch" || args[0] === "fit") {
    const count = Number(value("--users", "6000")), ratings = value("--ratings", "data/ratings"), dir = value("--dir", "data/practice");
    if (!Number.isInteger(count) || count < 4) throw new Error("--users must be a whole number, 4 or more");
    const { users } = await loadHistories(ratings);
    const end = users.reduce((max, h) => Math.max(max, h.points.at(-1)!.at), 0);
    if (args[0] === "fetch") return fetchPractice(ratings, dir, users, count, end);
    const cutoff = Date.parse(`${value("--cutoff", "2025-07-01")}T00:00:00Z`) / 1000;
    if (!Number.isFinite(cutoff)) throw new Error("--cutoff must be a date like 2025-07-01");
    const study = await loadStudy(users, dir, count, value("--catalog", "data/cf-problemset.json"), end);
    // A partial sample would let someone look early and stop when the result is nice.
    if (study.waiting) throw new Error(`${study.waiting} users are not downloaded yet; finish "fetch" first`);
    console.log(JSON.stringify({ missing: study.missing, rows: study.rows.length, ...evaluate(study.rows, study.seen, cutoff) }, null, 1));
    return;
  }
  console.error(usage); process.exit(args[0] === "--help" ? 0 : 1);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
