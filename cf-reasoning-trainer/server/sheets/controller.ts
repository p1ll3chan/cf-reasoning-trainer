// /api/sheets (C3). Bodies are validated here; visibility and club roles are checked in the service.
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { asyncHandler, HttpError } from "../http";
import { requireAuth } from "../middlewares/security";
import type { createSheetService } from "./service";
import { createSheetInput, renameSheetInput, shareSheetInput } from "../../shared/sheets";
import { timeZone } from "../../shared/training";
import { sheetStyleInput } from "../../shared/practice";
import { SHEET_TEMPLATES, sheetTemplate } from "../../shared/sheet-templates";

const id = z.coerce.number().int().positive();
function input<T extends z.ZodTypeAny>(schema: T, value: unknown): z.output<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid request data");
  return parsed.data;
}

export function sheetsRouter(sheets: ReturnType<typeof createSheetService>) {
  const router = Router();
  router.use(requireAuth);
  // Uploads and share changes are rare; cap them per process like club creation (OV14).
  const writeLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false,
    message: { message: "Too many sheet changes. Try again in an hour." } });

  router.get("/", asyncHandler(async (req, res) => { res.json(await sheets.list(req.user!.id)); }));
  router.get("/consistency", asyncHandler(async (req, res) => {
    // The browser's time zone is used only when the student has no training goal yet (U1 F17).
    const zone = timeZone.safeParse(req.query.tz);
    res.json(await sheets.consistency(req.user!.id, zone.success ? zone.data : undefined));
  }));
  router.post("/", writeLimiter, asyncHandler(async (req, res) => { res.status(201).json(await sheets.create(req.user!.id, input(createSheetInput, req.body))); }));
  // U6 default sheets: the library, and a copy of one into the caller's own sheets.
  router.get("/templates", (_req, res) => { res.json(SHEET_TEMPLATES.map(({ rows, ...t }) => ({ ...t, count: rows.length }))); });
  router.post("/templates/:templateId", writeLimiter, asyncHandler(async (req, res) => {
    const template = sheetTemplate(String(req.params.templateId));
    if (!template) throw new HttpError(404, "Sheet template not found");
    const created = await sheets.create(req.user!.id, { title: template.title, sourceName: `${template.by} · ${template.sourceUrl}`.slice(0, 200),
      clubIds: [], rows: template.rows.map((r, i) => ({ row: i + 1, link: r.link, title: r.title, note: r.note })) });
    await sheets.setStyle(created.id, req.user!.id, { color: template.color, wallpaper: template.wallpaper, sticker: template.sticker });
    res.status(201).json(created);
  }));
  router.patch("/:sheetId/style", asyncHandler(async (req, res) => {
    res.json(await sheets.setStyle(id.parse(req.params.sheetId), req.user!.id, input(sheetStyleInput, req.body)));
  }));
  router.get("/:sheetId", asyncHandler(async (req, res) => { res.json(await sheets.detail(id.parse(req.params.sheetId), req.user!.id)); }));
  router.patch("/:sheetId", asyncHandler(async (req, res) => {
    res.json(await sheets.rename(id.parse(req.params.sheetId), req.user!.id, input(renameSheetInput, req.body).title));
  }));
  router.delete("/:sheetId", asyncHandler(async (req, res) => { res.json(await sheets.remove(id.parse(req.params.sheetId), req.user!.id)); }));
  router.post("/:sheetId/share", writeLimiter, asyncHandler(async (req, res) => {
    res.json(await sheets.share(id.parse(req.params.sheetId), req.user!.id, input(shareSheetInput, req.body).clubIds));
  }));
  router.put("/:sheetId/items/:itemId/check", asyncHandler(async (req, res) => {
    res.json(await sheets.setCheck(id.parse(req.params.sheetId), id.parse(req.params.itemId), req.user!.id, true));
  }));
  router.delete("/:sheetId/items/:itemId/check", asyncHandler(async (req, res) => {
    res.json(await sheets.setCheck(id.parse(req.params.sheetId), id.parse(req.params.itemId), req.user!.id, false));
  }));
  return router;
}

/** Club-scoped sheet reads, mounted under /api/clubs/:clubId/sheets. */
export function clubSheetsRouter(sheets: ReturnType<typeof createSheetService>) {
  const router = Router({ mergeParams: true });
  router.use(requireAuth);
  router.get("/", asyncHandler(async (req, res) => { res.json(await sheets.clubSheets(id.parse(req.params.clubId), req.user!.id)); }));
  router.get("/:sheetId/progress", asyncHandler(async (req, res) => {
    res.json(await sheets.clubProgress(id.parse(req.params.clubId), id.parse(req.params.sheetId), req.user!.id));
  }));
  return router;
}
