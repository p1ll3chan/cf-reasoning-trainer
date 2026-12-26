// /api/practice (U2 workspace, U4 analytics, U7 settings) and /api/clubs/:clubId/world (U5).
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import { requireAuth } from "../middlewares/security";
import type { PracticeService } from "./service";
import type { ClubWorld } from "../clubs/world";
import type { Presence } from "../clubs/presence";
import type { Membership, ClubAction } from "../clubs/access";
import { appearanceInput, blitzAnswerInput, blitzInput, contestInput, focusInput, focusSetInput, leaderboardOptInput, messageInput, problemKey, runInput, workspaceInput } from "../../shared/practice";

const id = z.coerce.number().int().positive();
function input<T extends z.ZodTypeAny>(schema: T, value: unknown): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid request data");
  return parsed.data;
}
const limiter = (windowMinutes: number, limit: number, message: string) => rateLimit({ windowMs: windowMinutes * 60_000, limit,
  standardHeaders: "draft-8", legacyHeaders: false, message: { message } });

export function practiceRouter(practice: PracticeService) {
  const router = Router();
  router.use(requireAuth);
  // Each run compiles in the sandbox; a few a minute is plenty for a person and bounds the machine.
  const runLimiter = limiter(10, 40, "Too many runs. Wait a few minutes and try again.");
  const key = (raw: unknown) => input(problemKey, raw);

  router.get("/analytics", asyncHandler(async (req, res) => { res.json(await practice.analytics(req.user!.id)); }));
  router.get("/appearance", asyncHandler(async (req, res) => { res.json(await practice.appearance(req.user!.id)); }));
  router.put("/appearance", asyncHandler(async (req, res) => { res.json(await practice.setAppearance(req.user!.id, input(appearanceInput, req.body))); }));
  router.get("/focus", asyncHandler(async (req, res) => { res.json(await practice.focus(req.user!.id)); }));
  router.put("/focus", asyncHandler(async (req, res) => { res.json(await practice.setFocus(req.user!.id, input(focusInput, req.body).tags)); }));
  router.post("/focus-sets", limiter(60, 20, "Too many focus sets. Try again in an hour."), asyncHandler(async (req, res) => {
    res.status(201).json(await practice.createFocusSet(req.user!.id, input(focusSetInput, req.body)));
  }));
  router.get("/problems/:key", asyncHandler(async (req, res) => { res.json(await practice.workspace(req.user!.id, key(req.params.key))); }));
  router.put("/problems/:key", asyncHandler(async (req, res) => { res.json(await practice.save(req.user!.id, key(req.params.key), input(workspaceInput, req.body))); }));
  router.post("/problems/:key/run", runLimiter, asyncHandler(async (req, res) => {
    res.json(await practice.run(req.user!.id, key(req.params.key), input(runInput, req.body)));
  }));
  return router;
}

export function clubWorldRouter(world: ClubWorld, presence: Presence, requireMembership: (clubId: number, userId: number, action?: ClubAction) => Promise<Membership>) {
  const router = Router({ mergeParams: true });
  router.use(requireAuth);
  const member = (req: { params: Record<string, string>; user?: { id: number } }) => requireMembership(id.parse(req.params.clubId), req.user!.id);
  const chatLimiter = limiter(1, 30, "You're sending messages too fast. Wait a moment.");
  const syncLimiter = limiter(5, 20, "Too many result checks. Wait a few minutes.");

  router.get("/messages", asyncHandler(async (req, res) => {
    const after = req.query.after === undefined ? 0 : z.coerce.number().int().min(0).parse(req.query.after);
    res.json(await world.messages(await member(req), after));
  }));
  router.post("/messages", chatLimiter, asyncHandler(async (req, res) => { res.status(201).json(await world.post(await member(req), input(messageInput, req.body).body)); }));
  router.get("/leaderboard", asyncHandler(async (req, res) => { res.json(await world.leaderboard(await member(req))); }));
  router.put("/leaderboard/me", asyncHandler(async (req, res) => { res.json(await world.setLeaderboard(await member(req), input(leaderboardOptInput, req.body).on)); }));
  router.get("/online", asyncHandler(async (req, res) => { res.json(await presence.list(await member(req))); }));
  router.put("/online/me", asyncHandler(async (req, res) => { res.json(await presence.share(await member(req), input(leaderboardOptInput, req.body).on)); }));
  router.get("/players", asyncHandler(async (req, res) => { res.json(await world.players(await member(req))); }));
  router.get("/blitz", asyncHandler(async (req, res) => { res.json(await world.blitzList(await member(req))); }));
  router.post("/blitz", asyncHandler(async (req, res) => { res.status(201).json(await world.challenge(await member(req), input(blitzInput, req.body))); }));
  router.post("/blitz/:matchId/answer", asyncHandler(async (req, res) => {
    res.json(await world.answer(await member(req), id.parse(req.params.matchId), input(blitzAnswerInput, req.body).accept));
  }));
  router.post("/blitz/:matchId/check", syncLimiter, asyncHandler(async (req, res) => { res.json(await world.check(await member(req), id.parse(req.params.matchId))); }));
  router.get("/contests", asyncHandler(async (req, res) => { res.json(await world.contests(await member(req))); }));
  router.post("/contests", asyncHandler(async (req, res) => { res.status(201).json(await world.createContest(await member(req), input(contestInput, req.body))); }));
  router.get("/contests/:contestId", asyncHandler(async (req, res) => { res.json(await world.contest(await member(req), id.parse(req.params.contestId))); }));
  router.post("/contests/:contestId/refresh", syncLimiter, asyncHandler(async (req, res) => {
    res.json(await world.contest(await member(req), id.parse(req.params.contestId), true));
  }));
  return router;
}
