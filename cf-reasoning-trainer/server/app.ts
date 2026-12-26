import { createPracticeService } from "./practice/service";
import { createClubWorld } from "./clubs/world";
import { createClubCalendar } from "./clubs/calendar";
import { createClubLibrary } from "./clubs/library";
import { createClubAnnouncements } from "./clubs/announcements";
import { createPresence } from "./clubs/presence";
import { createTryoutService } from "./tryout/service";
import { createBlogService } from "./blogs/service";
import { createHomeService } from "./home/service";
import { createContestFeed } from "./clubs/contest-feed";
import { createClubService } from "./clubs/service";
import { createSheetService } from "./sheets/service";
import { createContactService } from "./services/contact.service";
import { SHEET_BODY_LIMIT } from "../shared/sheets";
import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import type { Pool } from "pg";
import type { Database } from "./db";
import type { Config } from "./config";
import { assertDatabaseIdentity } from "./db/identity";
import { createAuthService } from "./services/auth.service";
import { createNotesService } from "./services/notes.service";
import { setupPassport } from "./passport";
import { mutationProtection } from "./middlewares/security";
import { createRoutes } from "./routes";
import { asyncHandler, errorHandler, HttpError } from "./http";
import { createCodeforcesClient, postgresRequestGate, type CodeforcesClient } from "./codeforces/client";
import { createStatementService } from "./statements/service";
import { createCoachService } from "./coach/service";
import { createResourceService } from "./resources/service";
import { createOpenRouterChat, type OpenRouterChat } from "./resources/openrouter";
import { createCatalogService } from "./codeforces/catalog";
import { createProfileService } from "./codeforces/profile";
import { createTrainingService } from "./training/service";
import { loadSkillPriors } from "./training/skill-priors";
import { createReasoningService } from "./reasoning/service";
import { createCoverageService } from "./reasoning/coverage";
import { createConfiguredReasoningModel } from "./reasoning/default-model";
import type { ModelAdapter } from "./reasoning/model";
import { frontProxy } from "./middlewares/front-proxy";

export type LogEvent = { method: string; route: string; status: number; durationMs: number };
export async function createApp(config: Config, database: { pool: Pool; db: Database }, log: (event: LogEvent) => void = event => console.log(JSON.stringify(event)), cfClient?: CodeforcesClient,
  reasoningModel?: ModelAdapter, statementOptions?: Partial<Parameters<typeof createStatementService>[1]>, aiChat?: OpenRouterChat, feedFetch?: typeof fetch) {
  await assertDatabaseIdentity(database.pool, config.DATABASE_ID);
  const app = express();
  app.disable("x-powered-by");
  app.set("env", config.NODE_ENV);
  app.use(helmet({
    contentSecurityPolicy: config.NODE_ENV === "production" ? { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"], imgSrc: ["'self'", "data:"], connectSrc: ["'self'"],
      objectSrc: ["'none'"], frameAncestors: ["'none'"], formAction: ["'self'"],
    } } : false,
    strictTransportSecurity: config.NODE_ENV === "production" ? undefined : false,
    crossOriginEmbedderPolicy: false,
  }));
  app.use(frontProxy(config));
  app.get("/healthz", (_req, res) => { res.json({ status: "ok" }); });
  app.use("/api", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
  app.use("/api", (req, res, next) => {
    const start = performance.now();
    res.on("finish", () => log({ method: req.method, route: typeof req.route?.path === "string" ? req.route.path : "unmatched", status: res.statusCode, durationMs: Math.round(performance.now() - start) }));
    next();
  });
  // C12: a page of blog posts asks for many small pictures at once, and a whole class can share one address, so they are
  // served ahead of the general limit. They are public pictures, and only those of saved posts exist here.
  const blogs = createBlogService(database.pool, feedFetch);
  app.get("/api/blogs/images/:key", rateLimit({ windowMs: 60_000, limit: 3000, standardHeaders: "draft-8", legacyHeaders: false }), asyncHandler(async (req, res) => {
    const image = /^[0-9a-f]{64}$/.test(String(req.params.key)) ? await blogs.image(String(req.params.key)) : null;
    if (!image) throw new HttpError(404, "Picture not available");
    res.set({ "Content-Type": image.contentType, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" }).send(image.body);
  }));
  // Limit anonymous session creation as well as general API use.
  app.use("/api", rateLimit({ windowMs: 60_000, limit: 300, standardHeaders: "draft-8", legacyHeaders: false,
    message: { message: "Too many requests" },
  }));
  // Sheet uploads carry up to 500 rows of JSON, so only that route gets a larger body limit (C3 OV1).
  // Once a body is parsed, the general 16 KB parser below skips it.
  const sheetBody = express.json({ limit: SHEET_BODY_LIMIT, strict: true });
  app.use("/api/sheets", (req, res, next) => req.method === "POST" && req.path === "/" ? sheetBody(req, res, next) : next());
  // The practice workspace saves code (64 KB) and up to ten samples, so its problem routes get their own limit (U2).
  const workspaceBody = express.json({ limit: "512kb", strict: true });
  app.use("/api/practice/problems", (req, res, next) => req.method === "PUT" || req.method === "POST" ? workspaceBody(req, res, next) : next());
  // C8: a captured statement is up to 512 KB of Codeforces HTML, so only the capture route gets this limit.
  const captureBody = express.json({ limit: "600kb", strict: true });
  app.use("/api/problems", (req, res, next) => req.method === "POST" && /^\/\d+\/[A-Z][0-9]?\/capture$/.test(req.path) ? captureBody(req, res, next) : next());
  app.use("/api", express.json({ limit: "16kb", strict: true }));
  const auth = await createAuthService(database.db);
  const { passport, store } = setupPassport(app, database.pool, auth, config);
  const client = cfClient ?? createCodeforcesClient({ gate: postgresRequestGate(database.pool) });
  const catalog = createCatalogService(database.db, database.pool, client);
  const clubService = createClubService(database.pool, catalog.fetchLatest), sheetService = createSheetService(database.pool);
  const profileService = createProfileService(database.db, database.pool, client);
  const contestFeed = createContestFeed(database.pool, { codeforces: client, fetchImpl: feedFetch });
  const presence = createPresence(database.pool);
  app.use("/api", (req, _res, next) => { if (req.user) { if (req.path === "/logout") presence.leave(req.user.id); else presence.touch(req.user.id); } next(); });
  app.use("/api", mutationProtection(config), createRoutes(auth, createNotesService(database.db), passport, config,
    catalog, profileService,
    createTrainingService(database.db, database.pool, undefined, { recommender: config.RECOMMENDER, priors: config.RECOMMENDER === "rules" ? null : loadSkillPriors() }), createReasoningService(database.db, database.pool, config, reasoningModel ?? createConfiguredReasoningModel(config)),
    createCoverageService(database.pool), clubService, sheetService, createContactService(database.pool), createPracticeService(database.pool),
    createClubWorld(database.pool, { consistency: userId => sheetService.consistency(userId), fetchLatestProblems: catalog.fetchLatest, syncUser: async userId => {
      const { rows: [p] } = await database.pool.query<{ handle: string }>("select handle from user_cf_profiles where user_id=$1 and active", [userId]);
      if (p) await profileService.sync(userId, p.handle);
    } }),
    createStatementService(database.pool, { gate: postgresRequestGate(database.pool), ...statementOptions }), createCoachService(database.pool),
    createResourceService(database.pool, { enabled: config.AI_COACH_ENABLED === "true",
      chat: aiChat ?? (config.OPENROUTER_API_KEY ? createOpenRouterChat(config.OPENROUTER_API_KEY) : null),
      modelStudent: config.AI_COACH_MODEL_STUDENT, modelClub: config.AI_COACH_MODEL_CLUB,
      inputUsdPerM: config.AI_COACH_INPUT_USD_PER_M, outputUsdPerM: config.AI_COACH_OUTPUT_USD_PER_M,
      spendLimitUsd: config.AI_COACH_SPEND_LIMIT_USD, dailyCallsPerClub: config.AI_COACH_DAILY_CALLS_PER_CLUB }),
    createClubCalendar(database.pool, contestFeed), createClubLibrary(database.pool), createClubAnnouncements(database.pool), blogs, createHomeService(database.pool, contestFeed, sheetService), presence, createTryoutService(client)));
  app.use(errorHandler);
  return { app, close: () => store.close() };
}
