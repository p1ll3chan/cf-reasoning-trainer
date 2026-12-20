// S2 routes: students send and read their requests; coaches read their club's inbox and reply.
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { asyncHandler, HttpError } from "../http";
import { requireAuth } from "../middlewares/security";
import type { CoachService } from "./service";

const sendLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 15, standardHeaders: "draft-8", legacyHeaders: false,
  keyGenerator: req => String(req.user?.id ?? "anonymous"), message: { message: "That's a lot of requests in an hour. Try again later." } });
const id = (raw: string) => { const n = Number(raw); if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "Invalid id"); return n; };

export function coachRouter(coach: CoachService) {
  const router = Router();
  router.use(requireAuth);
  router.get("/notifications", asyncHandler(async (req, res) => { res.json(await coach.notifications(req.user!.id)); }));
  router.get("/requests", asyncHandler(async (req, res) => { res.json(await coach.mine(req.user!.id)); }));
  router.post("/requests", sendLimiter, asyncHandler(async (req, res) => { res.status(201).json(await coach.send(req.user!.id, req.body)); }));
  router.post("/requests/seen", asyncHandler(async (req, res) => { await coach.markSeen(req.user!.id); res.status(204).end(); }));
  return router;
}

export function clubCoachRouter(coach: CoachService) {
  const router = Router({ mergeParams: true });
  router.use(requireAuth);
  router.get("/", asyncHandler(async (req, res) => { res.json(await coach.inbox(id(req.params.clubId), req.user!.id)); }));
  router.post("/:requestId/reply", asyncHandler(async (req, res) => { res.json(await coach.reply(id(req.params.clubId), id(req.params.requestId), req.user!.id, req.body)); }));
  return router;
}
