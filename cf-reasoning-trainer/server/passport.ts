import { Passport } from "passport";
import { Strategy as LocalStrategy } from "passport-local";
import type { Express, Request } from "express";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import type { Pool } from "pg";
import type { AuthService } from "./services/auth.service";
import type { PublicUser } from "../shared/contracts";
import { ttlCache } from "./cache";
import { type Config, SESSION_MAX_AGE_MS } from "./config";

declare global { namespace Express { interface User extends PublicUser {} } }
export function sessionCookie(config: Config) {
  return { httpOnly: true, secure: config.NODE_ENV === "production", sameSite: "lax" as const, path: "/" };
}
export function cookieName(config: Config) { return config.NODE_ENV === "production" ? "__Host-cf.sid" : "cf.sid"; }

/** Reading a session and its account costs two database trips on every request, so both are remembered this long. */
const REMEMBER_MS = 60_000;
/** Sessions kept in memory as text, so each request gets its own copy. Every change goes to the database first. */
function rememberSessions(store: session.Store) {
  const read = store.get.bind(store), write = store.set.bind(store), destroy = store.destroy.bind(store);
  const cache = ttlCache((sid: string) => new Promise<string | null>((resolve, reject) =>
    read(sid, (error, data) => error ? reject(error) : resolve(data ? JSON.stringify(data) : null))), REMEMBER_MS);
  store.get = (sid, done) => { cache.get(sid).then(text => { if (!text) cache.drop(sid); done(null, text ? JSON.parse(text) : null); }, done); };
  store.set = (sid, data, done) => write(sid, data, error => { cache.drop(sid); done?.(error); });
  store.destroy = (sid, done) => { cache.drop(sid); destroy(sid, error => { cache.drop(sid); done?.(error); }); };
}

export function setupPassport(app: Express, pool: Pool, auth: AuthService, config: Config) {
  const PgSession = connectPgSimple(session);
  const store = new PgSession({ pool, tableName: "sessions", createTableIfMissing: false, pruneSessionInterval: 6 * 60 * 60, // every minute would keep a sleeping database awake around the clock
    disableTouch: true, // a session ends a fixed time after sign-in (authenticatedAt), so extending it on every request did nothing
    errorLog: () => console.error("Session storage unavailable"),
  });
  rememberSessions(store);
  const accounts = ttlCache((id: number) => auth.findAccount(id), REMEMBER_MS);
  const passport = new Passport();
  app.set("trust proxy", config.TRUST_PROXY === "loopback" ? "loopback" : false);
  app.use("/api", session({
    name: cookieName(config), secret: config.SESSION_SECRET, resave: false, saveUninitialized: false, store,
    cookie: { ...sessionCookie(config), maxAge: SESSION_MAX_AGE_MS },
  }));
  app.use("/api", passport.initialize(), passport.session());
  app.use("/api", (req, res, next) => {
    if (req.isAuthenticated() && (!req.session.authenticatedAt || Date.now() - req.session.authenticatedAt >= SESSION_MAX_AGE_MS)) {
      req.session.destroy(error => {
        if (error) { next(error); return; }
        res.clearCookie(cookieName(config), sessionCookie(config));
        res.status(401).json({ message: "Session expired" });
      });
      return;
    }
    next();
  });
  passport.use(new LocalStrategy(async (username, password, done) => {
    try { done(null, await auth.authenticate(username, password)); } catch (error) { done(error); }
  }));
  passport.serializeUser((user, done) => done(null, user.id));
  passport.deserializeUser(async (req: Request, id: number, done: (error: unknown, user?: PublicUser | false) => void) => {
    try {
      const account = await accounts.get(id);
      // A password reset signs every device out: sessions that began before it no longer count.
      const stale = account?.passwordChangedAt && (req.session.authenticatedAt ?? 0) <= account.passwordChangedAt.getTime();
      done(null, account && !stale ? account.user : false);
    } catch (error) { done(error); }
  });
  return { passport, store, forgetAccount: (id: number) => accounts.drop(id) };
}
