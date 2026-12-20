// S2 coach requests: a student's suggestion or request to their club's coaches, answered by a coach.
import { z } from "zod";

export const COACH_KINDS = ["suggestion", "request"] as const;
export const coachRequestInput = z.object({
  clubId: z.number().int().positive(),
  kind: z.enum(COACH_KINDS),
  body: z.string().trim().min(5, "Write at least a few words").max(2000),
  problemKey: z.string().regex(/^c:\d{1,6}:[A-Z][0-9]?$/).optional(),
}).strict();
export type CoachRequestInput = z.infer<typeof coachRequestInput>;
export const coachReplyInput = z.object({ reply: z.string().trim().min(1, "Write a reply").max(4000) }).strict();
