import { Router } from "express";
import { z } from "zod";
import { dayOverrideInput, goalInput, goalOddsQuery, trainingEvent } from "../../shared/training";
import { asyncHandler } from "../http";
import { requireAuth } from "../middlewares/security";
import type { createTrainingService } from "../training/service";
import type { createDebriefService } from "../training/debrief";

export function trainingRouter(service: ReturnType<typeof createTrainingService>, debrief: ReturnType<typeof createDebriefService>) {
  const router = Router();
  router.use(requireAuth);
  router.get("/overview", asyncHandler(async (req, res) => { res.json(await service.overview(req.user!.id)); }));
  // The caller's own topic skills (U1 D48); there is no route to another user's.
  router.get("/skill", asyncHandler(async (req, res) => { res.json(await service.skillProfile(req.user!.id)); }));
  router.get("/goal-odds", asyncHandler(async (req, res) => { const q = goalOddsQuery.parse(req.query); res.json(await service.goalOdds(req.user!.id, q.target, q.deadline)); }));
  router.get("/track", asyncHandler(async (req, res) => { res.json(await service.goalTrack(req.user!.id)); }));
  router.put("/goal", asyncHandler(async (req, res) => { res.json(await service.setGoal(req.user!.id, goalInput.parse(req.body))); }));
  router.put("/day", asyncHandler(async (req, res) => { res.json(await service.setDayOverride(req.user!.id, dayOverrideInput.parse(req.body))); }));
  router.post("/plan", asyncHandler(async (req, res) => { res.json(await service.planToday(req.user!.id)); }));
  router.post("/assignments/:id/event", asyncHandler(async (req, res) => {
    const id = z.coerce.number().int().positive().parse(req.params.id);
    res.json(await service.event(req.user!.id, id, trainingEvent.parse(req.body)));
  }));
  // Post-attempt only, owner only (enforced in the debrief service).
  router.get("/assignments/:id/debrief", asyncHandler(async (req, res) => {
    res.json(await debrief.get(req.user!.id, z.coerce.number().int().positive().parse(req.params.id)));
  }));
  router.post("/assignments/:id/debrief", asyncHandler(async (req, res) => {
    res.json(await debrief.decide(req.user!.id, z.coerce.number().int().positive().parse(req.params.id), req.body));
  }));
  router.get("/history", asyncHandler(async (req, res) => {
    const query = z.object({ beforeId: z.coerce.number().int().positive().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }).parse(req.query);
    res.json(await service.history(req.user!.id, query.beforeId, query.limit));
  }));
  return router;
}
