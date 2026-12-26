import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: {
    "@": path.resolve(import.meta.dirname, "client/src"),
    "@shared": path.resolve(import.meta.dirname, "shared"),
  } },
  root: path.resolve(import.meta.dirname, "client"),
  build: { outDir: path.resolve(import.meta.dirname, "dist/public"), emptyOutDir: true,
    // Fonts stay files: production's content security policy (server/app.ts) blocks fonts written into the CSS.
    assetsInlineLimit: file => /\.(woff2?|ttf|otf)$/.test(file) ? false : undefined },
  server: { host: "127.0.0.1", allowedHosts: ["localhost"], fs: { strict: true, deny: ["**/.*"] } },
});
