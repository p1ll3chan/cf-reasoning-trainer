import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import path from "node:path";
import { readConfig } from "./config";
import { createDatabase } from "./db";
import { createApp } from "./app";
import { errorHandler } from "./http";

export async function startServer() {
  const config = readConfig();
  const database = createDatabase(config);
  try {
    const { app, close: closeSessions } = await createApp(config, database);
    const server = createServer(app);
    let closeVite: (() => Promise<void>) | undefined;
    if (process.env.NODE_ENV === "production") {
      const publicDir = path.resolve(import.meta.dirname, "public");
      // Built files have a hash in their name, so browsers and Vercel's edge can keep them; screenshots change now and then.
      app.use("/assets", express.static(path.join(publicDir, "assets"), { index: false, immutable: true, maxAge: "365d",
        setHeaders: res => { res.set("CDN-Cache-Control", "public, s-maxage=31536000"); } }), (_req, res) => { res.sendStatus(404); });
      app.use(express.static(publicDir, { index: false, setHeaders: (res, file) => {
        if (/\.(webp|png|jpg|svg|ico|woff2?)$/.test(file)) res.set({ "Cache-Control": "public, max-age=86400", "CDN-Cache-Control": "public, s-maxage=86400" }); } }));
      app.get("*", (_req, res) => res.sendFile(path.join(publicDir, "index.html"), { headers: { "Cache-Control": "no-cache" } }));
    } else {
      const { setupVite } = await import("./vite");
      closeVite = await setupVite(server, app);
    }
    app.use(errorHandler);
    await new Promise<void>((resolve, reject) => { server.once("error", reject); server.listen(config.PORT, config.HOST, resolve); });
    console.log(`mycpteam listening on ${config.HOST}:${config.PORT}`);
    let closing = false;
    return async () => {
      if (closing) return;
      closing = true;
      await closeVite?.();
      await new Promise<void>(resolve => server.close(() => resolve()));
      closeSessions();
      await database.pool.end();
    };
  } catch (error) { await database.pool.end(); throw error; }
}

// Startup is invoked by portable development/production entrypoints.
