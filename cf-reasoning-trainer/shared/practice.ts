// U2-U7 shared contracts: practice workspace, appearance, sheet looks, focus sets and the club world.
import { z } from "zod";
import { TRAINING_RATING_RANGE } from "./ratings";

// ---- U2 practice workspace -------------------------------------------------------------
export const PRACTICE_LIMITS = { source: 65536, notes: 20000, samples: 10, sampleText: 20000 } as const;
const sample = z.object({ input: z.string().max(PRACTICE_LIMITS.sampleText), output: z.string().max(PRACTICE_LIMITS.sampleText) }).strict();
export const problemKey = z.string().regex(/^c:\d{1,6}:[A-Z][0-9]?$/, "Unknown problem");
export const workspaceInput = z.object({
  source: z.string().max(PRACTICE_LIMITS.source, "Code is longer than 64 KB").optional(),
  notes: z.string().max(PRACTICE_LIMITS.notes, "Notes are longer than 20,000 characters").optional(),
  samples: z.array(sample).max(PRACTICE_LIMITS.samples).optional(),
}).strict();
export const runInput = z.object({
  source: z.string().min(1, "Write some code first").max(PRACTICE_LIMITS.source),
  samples: z.array(sample).min(1, "Add at least one sample test").max(PRACTICE_LIMITS.samples),
}).strict();

// ---- U7 appearance ---------------------------------------------------------------------
// Accents keep ink text readable on top (DESIGN.md: pink uses ink text, never white).
export const ACCENTS = { pink: "330 81% 60%", amber: "43 96% 56%", green: "142 69% 58%", sky: "199 89% 60%", violet: "258 90% 76%", orange: "25 95% 60%" } as const;
export const WALLPAPERS = ["none", "grid", "dots", "lambda", "stripes", "waves"] as const;
/** "system" follows the device. */
export const MODES = ["light", "dark", "system"] as const;
export type Mode = (typeof MODES)[number];
export type Accent = keyof typeof ACCENTS;
export type Wallpaper = (typeof WALLPAPERS)[number];
export const appearanceInput = z.object({
  accent: z.enum(Object.keys(ACCENTS) as [Accent, ...Accent[]]),
  wallpaper: z.enum(WALLPAPERS),
  mode: z.enum(MODES).default("light"), // pages loaded before dark mode existed don't send it
}).strict();
export type Appearance = z.infer<typeof appearanceInput>;
export const DEFAULT_APPEARANCE: Appearance = { accent: "pink", wallpaper: "none", mode: "light" };

// ---- U6 sheet looks --------------------------------------------------------------------
export const SHEET_COLORS = { paper: "#FFFFFF", pink: "#FBCFE8", amber: "#FDE68A", green: "#BBF7D0", sky: "#BAE6FD", violet: "#DDD6FE", ink: "#111111" } as const;
export const SHEET_STICKERS = ["", "star", "fire", "rocket", "brain", "trophy", "heart", "bolt", "coffee", "target"] as const;
export type SheetColor = keyof typeof SHEET_COLORS;
export const sheetStyleInput = z.object({
  color: z.enum(Object.keys(SHEET_COLORS) as [SheetColor, ...SheetColor[]]),
  wallpaper: z.enum(WALLPAPERS),
  sticker: z.enum(SHEET_STICKERS),
}).strict();

// ---- U7 focus tags and focus sets ------------------------------------------------------
export const focusInput = z.object({
  tags: z.array(z.string().min(1).max(40)).max(8),
}).strict();
export const focusSetInput = z.object({
  tags: z.array(z.string().min(1).max(40)).min(1, "Pick at least one topic").max(4),
  count: z.number().int().min(10).max(100),
  low: z.number().int().min(TRAINING_RATING_RANGE[0]).max(TRAINING_RATING_RANGE[1]),
  high: z.number().int().min(TRAINING_RATING_RANGE[0]).max(TRAINING_RATING_RANGE[1]),
}).strict().refine(v => v.low <= v.high, "The lowest rating must be at or below the highest");

/** Difficulty of a 10-problem set, in steps of 100 from the student's level. In contests, people solve roughly
 *  85%, 65% and at most 40% of problems at these distances (docs/SOLVE_CHANCE_EVAL.md), so the three really differ. */
export const SET_LEVELS = [{ id: "easier", label: "Easier", from: -200 }, { id: "stretch", label: "Stretch", from: 0 }, { id: "hard", label: "Hard", from: 200 }] as const;
export type SetLevel = (typeof SET_LEVELS)[number]["id"];
export function setRange(skill: number, level: SetLevel): { low: number; high: number } {
  const [floor, ceiling] = TRAINING_RATING_RANGE, from = Math.floor(skill / 100) * 100 + SET_LEVELS.find(l => l.id === level)!.from;
  const low = Math.min(ceiling - 100, Math.max(floor, from));
  return { low, high: Math.max(floor, Math.min(ceiling, Math.max(low, from + 100))) };
}

// ---- U5 club world ---------------------------------------------------------------------
export const messageInput = z.object({ body: z.string().trim().min(1, "Write a message first").max(1000, "Messages are at most 1000 characters") }).strict();
export const leaderboardOptInput = z.object({ on: z.boolean() }).strict();
export type ClubOnline = { /** the caller shares their own status here */ sharing: boolean; online: Array<{ userId: number; name: string; role: string }> };
export const blitzInput = z.object({
  opponentId: z.number().int().positive(),
  rating: z.number().int().min(TRAINING_RATING_RANGE[0]).max(TRAINING_RATING_RANGE[1]).refine(r => r % 100 === 0, "Pick a rating in steps of 100"),
  minutes: z.number().int().min(10).max(120),
}).strict();
export const blitzAnswerInput = z.object({ accept: z.boolean() }).strict();
export const contestInput = z.object({
  title: z.string().trim().min(1, "Give the contest a name").max(120),
  startsAt: z.string().datetime({ offset: true, message: "Pick a start time" }),
  durationMinutes: z.number().int().min(15).max(600),
  problems: z.array(z.string().min(1).max(200)).min(1, "Add at least one problem").max(26),
}).strict();

/** ICPC-style standings from first accepted submissions inside the contest window. */
export type StandingRow = { userId: number; name: string; handle: string | null; solved: number; penalty: number;
  cells: Array<{ problemKey: string; solvedAtMinute: number | null; wrongBefore: number }> };
export function standings(members: Array<{ userId: number; name: string; handle: string | null }>, problemKeys: string[], startsAt: Date, durationMinutes: number,
  submissions: Array<{ userId: number; problemKey: string; verdict: string | null; createdAt: Date }>): StandingRow[] {
  const end = startsAt.getTime() + durationMinutes * 60_000;
  const rows = members.map(m => {
    const cells = problemKeys.map(problemKey => {
      const mine = submissions.filter(s => s.userId === m.userId && s.problemKey === problemKey && s.createdAt.getTime() >= startsAt.getTime() && s.createdAt.getTime() < end)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
      const firstOk = mine.findIndex(s => s.verdict === "OK");
      // Compile errors don't count against a team, as in ICPC rules.
      const wrongBefore = (firstOk === -1 ? mine : mine.slice(0, firstOk)).filter(s => s.verdict !== "COMPILATION_ERROR" && s.verdict !== "OK").length;
      return { problemKey, solvedAtMinute: firstOk === -1 ? null : Math.floor((mine[firstOk].createdAt.getTime() - startsAt.getTime()) / 60_000), wrongBefore };
    });
    const solvedCells = cells.filter(c => c.solvedAtMinute !== null);
    return { ...m, solved: solvedCells.length, penalty: solvedCells.reduce((sum, c) => sum + c.solvedAtMinute! + 20 * c.wrongBefore, 0), cells };
  });
  return rows.sort((a, b) => b.solved - a.solved || a.penalty - b.penalty || a.name.localeCompare(b.name));
}

/** Club leaderboard score: consistency first (active days and topic spread), never rating. */
export function consistencyScore(activeDays30: number, streak: number, tags30: number) {
  return activeDays30 * 10 + streak * 5 + tags30 * 3;
}
