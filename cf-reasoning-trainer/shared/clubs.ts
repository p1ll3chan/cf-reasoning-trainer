import { z } from "zod";
import { isoDay } from "./training";

// One role list for the server guard, the client and the SQL check (docs/CLUB_PLATFORM_PLAN.md, D16).
export const CLUB_ROLES = ["owner", "mentor", "student"] as const;
export type ClubRole = (typeof CLUB_ROLES)[number];

// D19 limits [estimated, adjustable].
export const CLUB_LIMITS = { ownedClubs: 5, members: 200, activeCodes: 10 } as const;

// Invite codes: 12 characters from an alphabet without look-alikes (no 0/O, 1/I/L).
export const INVITE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const INVITE_LENGTH = 12;
/** Uppercases and drops spaces and dashes, so "abcd-efgh-jkmn" and "ABCDEFGHJKMN" match. */
export function normalizeInviteCode(raw: string) { return raw.toUpperCase().replace(/[\s-]/g, ""); }
export function formatInviteCode(code: string) { return code.match(/.{1,4}/g)?.join("-") ?? code; }

export const clubNameInput = z.object({ name: z.string().trim().min(1, "Enter a club name").max(80) }).strict();
export const joinInput = z.object({ code: z.string().max(40).transform(normalizeInviteCode)
  .refine(code => code.length === INVITE_LENGTH && [...code].every(c => INVITE_ALPHABET.includes(c)), "We don't recognise that code. Check it and try again.") }).strict();
// C7 D60: student codes (default) for student accounts; mentor codes for faculty accounts.
export const INVITE_ROLES = ["student", "mentor"] as const;
export const inviteInput = z.object({ expiresInDays: z.number().int().min(1).max(365).optional(), role: z.enum(INVITE_ROLES).default("student") }).strict();
export const leadInput = z.object({ lead: z.boolean() }).strict();
export const roleInput = z.object({ role: z.enum(CLUB_ROLES) }).strict();
export const deleteClubInput = z.object({ confirmName: z.string().max(80) }).strict();
export const assignmentInput = z.object({
  problemKey: z.string().min(1).max(128),
  students: z.union([z.literal("all"), z.array(z.number().int().positive()).min(1).max(CLUB_LIMITS.members)]),
  dueOn: isoDay.optional(), note: z.string().trim().max(500).optional(),
}).strict();
export const assignmentDoneInput = z.object({ done: z.boolean() }).strict();
export const commentInput = z.object({ body: z.string().trim().min(1, "Write a comment first").max(2000) }).strict();

/** "1850C", "1850 C" or a Codeforces problem/contest link → { contestId, index }, else null. */
export function parseProblemRef(raw: string) {
  const text = raw.trim();
  const link = text.match(/codeforces\.com\/(?:problemset\/problem|contest|gym)\/(\d+)(?:\/problem)?\/([A-Za-z][0-9]?)/i);
  const plain = text.match(/^(\d+)\s*([A-Za-z][0-9]?)$/);
  const m = link ?? plain;
  return m ? { contestId: Number(m[1]), index: m[2].toUpperCase() } : null;
}
