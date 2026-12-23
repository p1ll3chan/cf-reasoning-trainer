// S1 routes. Signed-in users only: statements are the authors' copyright, so they are shown inside the
// private practice tool and never on public, indexable routes (no SSR, sitemap or SEO metadata).
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { asyncHandler, HttpError } from "../http";
import { requireAuth } from "../middlewares/security";
import { z } from "zod";
import { buildExtensionZip } from "../extension/package";
import { CAPTURE_HTML_LIMIT, CaptureError, StatementError, type StatementService } from "./service";

const problemId = (params: Record<string, string>) => {
  const contestId = Number(params.contestId), index = String(params.index);
  if (!/^\d{1,5}$/.test(String(params.contestId)) || contestId < 1 || !/^[A-Z][0-9]?$/.test(index)) throw new HttpError(400, "Invalid problem id");
  return { contestId, index };
};
const captureInput = z.object({ url: z.string().max(300), html: z.string().min(1).max(CAPTURE_HTML_LIMIT), extensionVersion: z.string().regex(/^\d{1,4}(\.\d{1,4}){0,3}$/) }).strict();

const limiter = (windowMinutes: number, limit: number) => rateLimit({ windowMs: windowMinutes * 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false,
  keyGenerator: req => String(req.user?.id ?? "anonymous"), message: { message: "Too many requests. Wait a few minutes." } });

export function statementsRouter(statements: StatementService, appOrigin: string) {
  const router = Router();
  // C8 (D67): the statement helper, packed once per process with this site's origin in its manifest.
  let helperZip: Promise<Buffer> | null = null;
  router.get("/extension/myicpcteam-helper.zip", requireAuth, limiter(10, 30), asyncHandler(async (_req, res) => {
    helperZip ??= buildExtensionZip(appOrigin).catch(error => { helperZip = null; throw error; });
    res.set({ "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="myicpcteam-helper.zip"', "Cache-Control": "private, no-cache" });
    res.send(await helperZip);
  }));
  // Mounted at /api, so auth is per route: a router-wide guard would turn every unknown /api path into 401.
  // Validate before any network call: contest 1..99999 (no gym), index A, B2, F1...
  router.get("/problems/:contestId/:index", requireAuth, limiter(10, 120), asyncHandler(async (req, res) => {
    const { contestId, index } = problemId(req.params);
    try { res.json(await statements.get(contestId, index, req.user!.id)); }
    catch (error) {
      if (!(error instanceof StatementError)) throw error;
      // Never upstream HTML or scraping details: a code, a message, and the metadata we already know.
      res.status(error.status).json({ code: error.code, message: error.message, meta: error.meta });
    }
  }));
  // C8: the workspace uploads what the student's extension read from a Codeforces page they opened.
  router.post("/problems/:contestId/:index/capture", requireAuth, limiter(10, 10), asyncHandler(async (req, res) => {
    const { contestId, index } = problemId(req.params);
    const parsed = captureInput.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, "Invalid capture");
    try { res.json(await statements.capture(req.user!.id, contestId, index, parsed.data)); }
    catch (error) { if (error instanceof CaptureError) throw new HttpError(422, error.message); throw error; }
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
