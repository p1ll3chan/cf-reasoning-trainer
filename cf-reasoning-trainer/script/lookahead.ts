import "dotenv/config";
import { writeFile } from "node:fs/promises";
import { readConfig } from "../server/config";
import { createDatabase } from "../server/db";
import { assertDatabaseIdentity } from "../server/db/identity";
import { selectLookahead } from "../server/training/lookahead";
import { REASONING_RATING_RANGE } from "../shared/ratings";

const usage = `lookahead: choose the next dataset problems to analyze for one account (Phase 5A-0)

Usage:
  npm run lookahead -- --user <id> [--limit <1-50>] [--out <selection.json>]
  npm run lookahead -- --help

Prints the training band, the rating window and up to 50 problem keys: unsolved,
not assigned in the last 14 days, not yet machine-verified, with an analyzable
statement and complete official tests that need no checker.
With --out it writes a backfill selection file. Next steps, both manual:
  npm run reasoning:backfill -- plan <selection.json>
  npm run reasoning:backfill -- create <selection.json> <approval.json>
A live run needs AI enabled, every key in AI_APPROVED_PROBLEM_KEYS and an
approval bound to that exact plan hash. This command spends nothing.
Spends money: no. Network: no.`;

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) { console.log(usage); process.exit(0); }
const value = (flag: string) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const userId = Number(value("--user"));
const limit = value("--limit") === undefined ? 50 : Number(value("--limit"));
const out = value("--out");
if (!Number.isInteger(userId) || userId < 1 || !Number.isInteger(limit) || limit < 1 || limit > 50 || (args.includes("--out") && !out)) {
  console.error("ERROR USAGE: expected --user <id> [--limit 1-50] [--out <file>]. Fix: npm run lookahead -- --help");
  process.exit(2);
}
const config = readConfig();
const database = createDatabase(config);
try {
  await assertDatabaseIdentity(database.pool, config.DATABASE_ID);
  const lookahead = await selectLookahead(database.db, database.pool, userId, undefined, limit);
  console.log(JSON.stringify(lookahead, null, 2));
  if (lookahead.status === "out_of_reasoning_range") console.error(`Training band ${lookahead.band} is outside the reasoning range ${REASONING_RATING_RANGE.join("-")}, so there is nothing to analyze. Side effects: none.`);
  else if (!lookahead.keys.length) console.error("No problems to analyze in this window. Side effects: none.");
  if (out && lookahead.keys.length) {
    await writeFile(out, JSON.stringify({ identities: lookahead.keys, limit: lookahead.keys.length }, null, 2) + "\n", { flag: "wx" });
    console.error(`Wrote ${out}. To approve these keys for a live run, set AI_APPROVED_PROBLEM_KEYS=${lookahead.keys.join(",")}`);
  }
} catch (error) {
  const reason = error instanceof Error && /goal|exists|EEXIST/.test(error.message) ? error.message : "database or file error";
  console.error(`ERROR LOOKAHEAD_FAILED: ${reason}. Side effects: none. Fix: check that the database is running and the account has a goal; --out refuses to overwrite a file.`);
  process.exitCode = 1;
} finally { await database.pool.end().catch(() => undefined); }
