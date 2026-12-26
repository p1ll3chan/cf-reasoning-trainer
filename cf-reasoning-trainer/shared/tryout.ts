import { z } from "zod";

// "Try it with your handle" on the front page: a visitor's own target odds, before signing up. Nothing about the visitor is stored.
export const tryoutInput = z.object({ handle: z.string().trim().regex(/^[A-Za-z0-9_.-]{3,32}$/, "Enter a Codeforces handle, such as tourist") }).strict();
export const TRYOUT_PERIODS = [90, 180] as const;
export type Tryout = { handle: string } & (
  | { status: "unrated" | "inactive" }
  | { status: "ok"; rating: number; /** chance per TRYOUT_PERIODS entry */ targets: Array<{ target: number; chances: number[] }> });
