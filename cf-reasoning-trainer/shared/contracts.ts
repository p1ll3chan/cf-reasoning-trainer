import { z } from "zod";

// C7 (D59): which sign-in page an account belongs to. Chosen at sign-up, fixed afterwards.
export const ACCOUNT_TYPES = ["student", "faculty"] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
const accountType = z.enum(ACCOUNT_TYPES);

const username = z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,32}$/, "Use 3–32 letters, numbers or underscores");
const password = z.string().min(12, "Use at least 12 characters").max(72)
  .refine(value => new TextEncoder().encode(value).length <= 72, "Password must be at most 72 UTF-8 bytes");
export const registerSchema = z.object({
  username, password, name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(254),
  accountType: accountType.default("student"),
}).strict();
export const loginSchema = z.object({
  username,
  password: z.string().min(1).max(72).refine(value => new TextEncoder().encode(value).length <= 72),
  /** The sign-in page used. A correct password on the wrong page is refused with a pointer to the right one. */
  as: accountType.optional(),
}).strict();
export const forgotPasswordSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254) }).strict();
export const resetPasswordSchema = z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/), password }).strict();
export const newPasswordSchema = password;
export const publicUserSchema = z.object({ id: z.number().int().positive(), username: z.string(), name: z.string(), accountType }).strict();
export const authResultSchema = z.object({ user: publicUserSchema, csrfToken: z.string() }).strict();
export const noteInputSchema = z.object({ title: z.string().trim().min(1).max(100), body: z.string().trim().max(2000) }).strict();
export const noteSchema = noteInputSchema.extend({ id: z.number().int().positive(), createdAt: z.string(), updatedAt: z.string() }).strict();
export const recordIdSchema = z.string().regex(/^[1-9]\d{0,9}$/).transform(Number).refine(value => value <= 2147483647);
export type PublicUser = z.infer<typeof publicUserSchema>;
export type RegisterInput = z.input<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type NoteInput = z.infer<typeof noteInputSchema>;
export type Note = z.infer<typeof noteSchema>;
