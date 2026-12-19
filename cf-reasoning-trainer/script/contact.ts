import "dotenv/config";
import { readConfig } from "../server/config";
import { createDatabase } from "../server/db";
import { assertDatabaseIdentity } from "../server/db/identity";
import { createContactService } from "../server/services/contact.service";

const usage = `contact: read messages sent through the public Contact page (U1 D54)

Usage:
  npm run contact [-- --limit <1-500>]

Prints the newest messages first as JSON. Reads only; nothing is changed or sent.`;
const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) { console.log(usage); process.exit(0); }
const i = args.indexOf("--limit");
const limit = i >= 0 ? Number(args[i + 1]) : 50;
if (!Number.isInteger(limit) || limit < 1 || limit > 500) { console.error("ERROR USAGE: --limit must be 1-500. Fix: npm run contact -- --help"); process.exit(2); }
const config = readConfig();
const database = createDatabase(config);
try {
  await assertDatabaseIdentity(database.pool, config.DATABASE_ID);
  const rows = await createContactService(database.pool).latest(limit);
  console.log(JSON.stringify(rows, null, 2));
  console.error(`${rows.length} message(s). Side effects: none.`);
} catch {
  console.error("ERROR CONTACT_FAILED: database error. Side effects: none. Fix: start the database (npm run db:local) and apply migrations (npm run db:migrate).");
  process.exitCode = 1;
} finally { await database.pool.end(); }
