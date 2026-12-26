import { practiceRouter, clubWorldRouter } from "../practice/controller";
import type { PracticeService } from "../practice/service";
import type { ClubWorld } from "../clubs/world";
import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import type { Passport } from "passport";
import { authController } from "../controllers/auth.controller";
import { notesController } from "../controllers/notes.controller";
import { requireAuth } from "../middlewares/security";
import type { AuthService } from "../services/auth.service";
import type { NotesService } from "../services/notes.service";
import type { Config } from "../config";
import { codeforcesRouter } from "../controllers/codeforces.controller";
import type { createCatalogService } from "../codeforces/catalog";
import type { createProfileService } from "../codeforces/profile";
import { trainingRouter } from "../controllers/training.controller";
import type { createTrainingService } from "../training/service";
import { createDebriefService } from "../training/debrief";
import { reasoningRouter } from "../controllers/reasoning.controller";
import type { createReasoningService } from "../reasoning/service";
import type { createCoverageService } from "../reasoning/coverage";
import type { ClubCalendarService } from "../clubs/calendar";
import type { ClubLibraryService } from "../clubs/library";
import type { Presence } from "../clubs/presence";
import type { TryoutService } from "../tryout/service";
import { tryoutInput } from "../../shared/tryout";
import type { ClubAnnouncementsService } from "../clubs/announcements";
import type { BlogService } from "../blogs/service";
import type { HomeService } from "../home/service";
import { timeZone } from "../../shared/training";
import { clubsRouter } from "../controllers/clubs.controller";
import type { createClubService } from "../clubs/service";
import type { createSheetService } from "../sheets/service";
import type { createContactService } from "../services/contact.service";
import { contactInput } from "../../shared/contact";
import { asyncHandler, HttpError } from "../http";
import { clubSheetsRouter, sheetsRouter } from "../sheets/controller";
import { statementsRouter } from "../statements/controller";
import { clubCoachRouter, coachRouter } from "../coach/controller";
import type { CoachService } from "../coach/service";
import { clubResourcesRouter } from "../resources/controller";
import type { ResourceService } from "../resources/service";
import type { StatementService } from "../statements/service";

export function createRoutes(auth: AuthService, notes: NotesService, passport: InstanceType<typeof Passport>, config: Config,
  catalog: ReturnType<typeof createCatalogService>, profiles: ReturnType<typeof createProfileService>, training: ReturnType<typeof createTrainingService>,
  reasoning: ReturnType<typeof createReasoningService>, coverage: ReturnType<typeof createCoverageService>,
  clubs: ReturnType<typeof createClubService>, sheets: ReturnType<typeof createSheetService>, contact: ReturnType<typeof createContactService>,
  practice: PracticeService, world: ClubWorld, statements: StatementService, coach: CoachService, resources: ResourceService, calendar: ClubCalendarService, library: ClubLibraryService, announcements: ClubAnnouncementsService, blogs: BlogService, home: HomeService, presence: Presence, tryout: TryoutService) {
  const router = Router();
  const authCtrl = authController(auth, passport, config);
  const notesCtrl = notesController(notes);
  // One shared limiter bounds both password verification and registration hashing.
  // Single-process deployment only; a shared store is required before horizontal scaling.
  const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: "draft-8", legacyHeaders: false,
    message: { message: "Too many authentication attempts; try again later" },
  });
  // Public contact form (U1 D54): a few messages per hour per address is plenty for people and costly for bots.
  const contactLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 5, standardHeaders: "draft-8", legacyHeaders: false,
    message: { message: "Too many messages from here. Try again in an hour." } });
  router.post("/contact", contactLimiter, asyncHandler(async (req, res) => {
    const parsed = contactInput.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid request data");
    res.status(201).json(await contact.submit(parsed.data, req.user?.id ?? null));
  }));
  // Public, so each address gets a few tries; the service also caps the total (server/tryout/service.ts).
  const tryoutLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 30, standardHeaders: "draft-8", legacyHeaders: false,
    message: { message: "That's a lot of handles from here. Try again in an hour." } });
  router.post("/tryout", tryoutLimiter, asyncHandler(async (req, res) => {
    const parsed = tryoutInput.safeParse(req.body);
    if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid request data");
    res.json(await tryout.read(parsed.data.handle));
  }));
  router.get("/csrf", authCtrl.csrf);
  router.post("/register", authLimiter, authCtrl.register);
  router.post("/login", authLimiter, authCtrl.login);
  router.post("/logout", requireAuth, authCtrl.logout);
  router.get("/user", requireAuth, authCtrl.me);
  router.get("/notes", requireAuth, notesCtrl.list);
  router.post("/notes", requireAuth, notesCtrl.create);
  router.get("/notes/:id", requireAuth, notesCtrl.get);
  router.put("/notes/:id", requireAuth, notesCtrl.update);
  router.delete("/notes/:id", requireAuth, notesCtrl.delete);
  router.use("/codeforces", codeforcesRouter(catalog, profiles));
  router.use("/training", trainingRouter(training, createDebriefService(training.pool)));
  router.use("/reasoning", reasoningRouter(reasoning, coverage));
  router.use("/sheets", sheetsRouter(sheets));
  router.use("/practice", practiceRouter(practice));
  router.use("/", statementsRouter(statements, config.APP_ORIGIN));
  router.use("/clubs/:clubId/sheets", clubSheetsRouter(sheets));
  router.use("/clubs/:clubId/world", clubWorldRouter(world, presence, clubs.requireMembership));
  router.use("/clubs/:clubId/coach-requests", clubCoachRouter(coach));
  router.use("/clubs/:clubId/resources", clubResourcesRouter(resources));
  router.use("/coach", coachRouter(coach));
  router.use("/clubs", clubsRouter(clubs, calendar, library, announcements));
  router.get("/blogs", requireAuth, asyncHandler(async (_req, res) => { res.json(await blogs.list()); }));
  router.get("/home", requireAuth, asyncHandler(async (req, res) => {
    const zone = timeZone.safeParse(req.query.tz);
    res.json(await home.read(req.user!.id, zone.success ? zone.data : undefined));
  }));
  router.use((_req, res) => { res.status(404).json({ message: "API route not found" }); });
  return router;
}
