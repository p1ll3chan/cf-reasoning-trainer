// The public address is a Vercel project that forwards every request here (vercel-link/vercel.json).
// Vercel adds a secret header, so its word on the visitor's address can be trusted; without the secret, anyone could
// name any address and slip past the per-address limits (sign-in, sign-up, handle lookups).
import { createHash, timingSafeEqual } from "node:crypto";
import { isIP } from "node:net";
import type { RequestHandler } from "express";
import type { Config } from "../config";

export const PROXY_HEADER = "x-mycpteam-proxy";
const digest = (value: string) => createHash("sha256").update(value).digest();

export function frontProxy(config: Pick<Config, "APP_ORIGIN" | "PROXY_SECRET">): RequestHandler {
  const secret = config.PROXY_SECRET ? digest(config.PROXY_SECRET) : null, publicHost = new URL(config.APP_ORIGIN).host;
  return (req, res, next) => {
    if (!secret) { next(); return; }
    const given = req.get(PROXY_HEADER), visitor = req.get("x-vercel-forwarded-for")?.trim() ?? "";
    delete req.headers[PROXY_HEADER];
    // Express takes the client address from the last hop in this header (trust proxy: loopback).
    if (given && isIP(visitor) && timingSafeEqual(digest(given), secret)) req.headers["x-forwarded-for"] = visitor;
    // Someone who opens this server's own address goes to the public one. Never for requests from Vercel: with a wrong
    // secret that would loop.
    else if (req.method === "GET" && !given && !req.get("x-vercel-id") && req.get("host") !== publicHost && req.path !== "/healthz"
      && !/^\/api(\/|$)/i.test(req.path) && req.get("accept")?.includes("text/html") && req.originalUrl.startsWith("/")) {
      res.set("Cache-Control", "no-store").redirect(302, config.APP_ORIGIN + req.originalUrl); return;
    }
    next();
  };
}
