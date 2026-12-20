// S1 routes. Signed-in users only: statements are the authors' copyright, so they are shown inside the
// private practice tool and never on public, indexable routes (no SSR, sitemap or SEO metadata).
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { asyncHandler, HttpError } from "../http";
import { requireAuth } from "../middlewares/security";
import { StatementError, type StatementService } from "./service";

const limiter = (windowMinutes: number, limit: number) => rateLimit({ windowMs: windowMinutes * 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false,
  keyGenerator: req => String(req.user?.id ?? "anonymous"), message: { message: "Too many requests. Wait a few minutes." } });

export function statementsRouter(statements: StatementService) {
  const router = Router();
  // Mounted at /api, so auth is per route: a router-wide guard would turn every unknown /api path into 401.
  // Validate before any network call: contest 1..99999 (no gym), index A, B2, F1...
  router.get("/problems/:contestId/:index", requireAuth, limiter(10, 120), asyncHandler(async (req, res) => {
    const contestId = Number(req.params.contestId), index = String(req.params.index);
    if (!/^\d{1,5}$/.test(String(req.params.contestId)) || contestId < 1 || !/^[A-Z][0-9]?$/.test(index)) throw new HttpError(400, "Invalid problem id");
    try { res.json(await statements.get(contestId, index)); }
    catch (error) {
      if (!(error instanceof StatementError)) throw error;
      // Never upstream HTML or scraping details: a code, a message, and the metadata we already know.
      res.status(error.status).json({ code: error.code, message: error.message, meta: error.meta });
    }
  }));
  router.get("/cf-image", requireAuth, limiter(10, 600), asyncHandler(async (req, res) => {
    const src = typeof req.query.src === "string" ? req.query.src : "";
    if (!src || src.length > 600) throw new HttpError(400, "Invalid image");
    const image = await statements.image(src);
    if (!image) throw new HttpError(404, "Image not available");
    res.set({ "Content-Type": image.contentType, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox" });
    res.send(image.body);
  }));
  return router;
}
