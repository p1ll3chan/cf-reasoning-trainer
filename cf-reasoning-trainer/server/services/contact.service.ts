import type { Pool } from "pg";
import type { z } from "zod";
import type { contactInput } from "../../shared/contact";

export function createContactService(pool: Pool) {
  return {
    /** Stores a message; a filled honeypot is accepted but never stored, so bots learn nothing. */
    async submit(input: z.output<typeof contactInput>, userId: number | null) {
      if (input.website.trim()) return { ok: true as const };
      await pool.query("insert into contact_messages(name,email,role,organization,message,user_id) values($1,$2,$3,$4,$5,$6)",
        [input.name, input.email, input.role, input.organization, input.message, userId]);
      return { ok: true as const };
    },
    async latest(limit = 50) {
      const { rows } = await pool.query(`select id,name,email,role,organization,message,created_at as "createdAt" from contact_messages order by created_at desc, id desc limit $1`, [limit]);
      return rows;
    },
  };
}
