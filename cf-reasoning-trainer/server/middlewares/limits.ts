// Request limits. A whole class can share one college address, so signed-in requests are counted per account and only
// anonymous ones per address. Single-process deployment only: a shared store is required before horizontal scaling.
import { ipKeyGenerator, rateLimit, type Options } from "express-rate-limit";
import type { Request } from "express";
import { HttpError } from "../http";

const address = (req: Request) => `ip:${ipKeyGenerator(req.ip ?? "")}`;
const accountOrAddress = (req: Request) => req.user ? `user:${req.user.id}` : address(req);
const limiter = (minutes: number, limit: number, message: string, keyGenerator: (req: Request) => string, extra: Partial<Options> = {}) =>
  rateLimit({ windowMs: minutes * 60_000, limit, standardHeaders: "draft-8", legacyHeaders: false, message: { message }, keyGenerator, ...extra });

/** For signed-in routes: each account has its own allowance. Without an account it falls back to the address. */
export const perAccount = (minutes: number, limit: number, message: string) => limiter(minutes, limit, message, accountOrAddress);

export const ADDRESS_CEILING = 10_000;
/** Runs before the session is read, so one address can't cause unlimited session lookups or add up many accounts.
 *  An open club home sends about 20 requests a minute, so this leaves room for a few hundred students. */
export const addressCeiling = () => limiter(1, ADDRESS_CEILING, "Too many requests", address);
/** Runs after the session is read: 600 a minute per account (someone clicking quickly through pages makes 300), or 300
 *  per address for anonymous traffic and new sessions. */
export const apiLimiter = () => rateLimit({ windowMs: 60_000, limit: req => req.user ? 600 : 300, standardHeaders: "draft-8", legacyHeaders: false,
  message: { message: "Too many requests" }, keyGenerator: accountOrAddress });

const AUTH_MESSAGE = "Too many authentication attempts; try again later";
/** Password guessing: 20 failed sign-ins per address in 15 minutes. A sign-in counts while it runs and is given back only
 *  if it succeeds, so parallel guesses can't slip past. The larger total bounds password hashing. */
export const signInLimiters = () => [
  limiter(15, 300, AUTH_MESSAGE, address),
  limiter(15, 20, AUTH_MESSAGE, address, { skipSuccessfulRequests: true }),
];
/** Every registration counts, successful or not: each one creates an account with its own allowance. Room for a few
 *  classes signing up together on launch day from one college address. */
export const registerLimiter = () => limiter(15, 200, AUTH_MESSAGE, address);

/** Password reset emails and new passwords, for one address in 15 minutes. The service also caps each account and the site. */
export const resetLimiter = () => limiter(15, 30, "Too many password resets from here; try again later", address);

/** Runs at most `active` jobs at once and queues up to `waiting` more; the rest are refused straight away. */
export function boundedQueue(active: number, waiting: number, message: string) {
  let running = 0;
  const queue: Array<() => void> = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (running < active) running++;
    else {
      if (queue.length >= waiting) throw new HttpError(503, message);
      await new Promise<void>(resolve => queue.push(resolve)); // the finishing job hands over its place
    }
    try { return await job(); }
    finally { const next = queue.shift(); if (next) next(); else running--; }
  };
}
