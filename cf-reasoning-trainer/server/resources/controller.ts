// C6 routes, staff only (seeStudents): GET is free (rules + cached AI), POST /rank may spend.
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import { requireAuth } from "../middlewares/security";
import type { ResourceService } from "./service";

const rankLimiter = rateLimit({ windowMs: 60 * 60_000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false,
  keyGenerator: req => String(req.user?.id ?? "anonymous"), message: { message: "That's a lot of AI rankings in an hour. Try again later." } });
const id = (raw: unknown) => { const n = Number(raw); if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "Invalid id"); return n; };
const rankBody = z.object({ student: z.number().int().positive().nullable().optional() }).strict();

export function clubResourcesRouter(resources: ResourceService) {
  const router = Router({ mergeParams: true });
  router.use(requireAuth);
  router.get("/", asyncHandler(async (req, res) => {
    const student = req.query.student === undefined || req.query.student === "" ? null : id(req.query.student);
    res.json(await resources.get(id(req.params.clubId), req.user!.id, student));
  }));
  router.post("/rank", rankLimiter, asyncHandler(async (req, res) => {
    const body = rankBody.safeParse(req.body);
    if (!body.success) throw new HttpError(400, "Send { student: id } or { student: null } for the whole club");
    res.json(await resources.rank(id(req.params.clubId), req.user!.id, body.data.student ?? null));
  }));
  return router;
}
