// Forgotten passwords: a single-use link by email. Only a hash of the link's secret is stored.
import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import type { Pool } from "pg";
import { BRAND } from "../../shared/brand";
import type { AccountType } from "../../shared/contracts";
import { HttpError } from "../http";
import type { Mailer } from "../mail";

export const RESET_MINUTES = 30;
export const ACCOUNT_DAILY = 5;
/** Below Gmail's daily sending limit, so nobody can use the form to get the mailbox blocked. */
export const SITE_DAILY = 300;
const LOCK = 7_340_128; // advisory lock: counting and adding a link happen together

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
type Options = { origin: string; mailer: Mailer | null; log?: (event: Record<string, unknown>) => void; onChanged?: (userId: number) => void };

export function createPasswordResetService(pool: Pool, { origin, mailer, log = event => console.warn(JSON.stringify(event)), onChanged = () => {} }: Options) {
  const send = async (mail: Parameters<Mailer>[0]) => {
    try { await mailer!(mail); } catch (error) { log({ event: "mail_failed", reason: error instanceof Error ? error.message : "unknown" }); }
  };

  async function issue(email: string) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("select pg_advisory_xact_lock($1)", [LOCK]);
      await client.query("delete from password_resets where created_at < now() - interval '1 day'");
      const { rows: [user] } = await client.query("select id, username, email from users where email=$1", [email]);
      const { rows: [sent] } = await client.query("select count(*)::int as site, count(*) filter (where user_id=$1)::int as account from password_resets", [user?.id ?? 0]);
      if (sent.site >= SITE_DAILY) log({ event: "password_reset_site_limit" });
      if (!user || sent.account >= ACCOUNT_DAILY || sent.site >= SITE_DAILY) { await client.query("commit"); return null; }
      const token = randomBytes(32).toString("base64url");
      await client.query("insert into password_resets(user_id,token_hash,expires_at) values($1,$2,now() + make_interval(mins => $3))", [user.id, hash(token), RESET_MINUTES]);
      await client.query("commit");
      return { user: user as { id: number; username: string; email: string }, token };
    } catch (error) { await client.query("rollback").catch(() => {}); throw error; } finally { client.release(); }
  }

  return {
    /** The answer is the same, and just as fast, whether or not the address has an account. */
    request(email: string) {
      if (!mailer) throw new HttpError(503, "Password reset by email isn't available right now. Use the contact page and we'll help you.");
      return { ok: true as const, done: issue(email).then(async issued => {
        if (!issued) return;
        // The secret is after "#", which browsers never send, so it stays out of server and proxy logs.
        await send({ to: issued.user.email, subject: `Reset your ${BRAND.name} password`, text:
`Someone asked to reset the password for your ${BRAND.name} account.

Your username: ${issued.user.username}

To choose a new password, open this link within ${RESET_MINUTES} minutes:
${origin}/reset-password#${issued.token}

If you didn't ask for this, ignore this email. Your password stays the same.
` });
      }).catch(error => { log({ event: "password_reset_failed", reason: (error as { code?: string })?.code ?? "unknown" }); }) };
    },

    async confirm(token: string, password: string): Promise<{ username: string; accountType: AccountType }> {
      const invalid = () => new HttpError(400, "This link has expired or was already used. Ask for a new one.");
      const { rows: [found] } = await pool.query("select 1 from password_resets where token_hash=$1 and used_at is null and expires_at > now()", [hash(token)]);
      if (!found) throw invalid(); // before the slow password hash
      const passwordHash = await bcrypt.hash(password, 12);
      const client = await pool.connect();
      let user: { id: number; username: string; email: string; accountType: AccountType };
      try {
        await client.query("begin");
        const { rows: [claimed] } = await client.query("update password_resets set used_at=now() where token_hash=$1 and used_at is null and expires_at > now() returning user_id", [hash(token)]);
        if (!claimed) throw invalid();
        // Every other link for the account stops working too.
        await client.query("update password_resets set used_at=now() where user_id=$1 and used_at is null", [claimed.user_id]);
        // Locked before the time is taken: a sign-in reads this row with a share lock (auth.service.ts), so it either began
        // earlier than that time or sees the new password.
        await client.query("select 1 from users where id=$1 for no key update", [claimed.user_id]);
        // Sessions that began before this moment are refused (server/passport.ts), so every device is signed out.
        ({ rows: [user] } = await client.query(`update users set password_hash=$2, password_changed_at=$3 where id=$1 returning id, username, email, account_type as "accountType"`, [claimed.user_id, passwordHash, new Date()]));
        await client.query("commit");
      } catch (error) { await client.query("rollback").catch(() => {}); throw error; } finally { client.release(); }
      onChanged(user.id);
      if (mailer) void send({ to: user.email, subject: `Your ${BRAND.name} password was changed`, text:
`The password for your ${BRAND.name} account ${user.username} was just changed, and every device was signed out.

If this wasn't you, reset it again at ${origin}/forgot-password and tell us at ${origin}/contact.
` });
      return { username: user.username, accountType: user.accountType };
    },
  };
}
export type PasswordResetService = ReturnType<typeof createPasswordResetService>;
