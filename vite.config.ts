import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { getRequestListener } from "@hono/node-server";
import path from "node:path";

/** Serves /api/* from the Hono app inside the Vite dev server (same code path as the Vercel Function). */
const apiDevServer = (): Plugin => ({
  name: "monarch-api-dev-server",
  apply: "serve",
  configResolved(config) {
    // Make .env / .env.local visible to server code (Vite only exposes VITE_* to the browser).
    for (const [key, value] of Object.entries(loadEnv(config.mode, config.root, ""))) {
      process.env[key] ??= value;
    }
  },
  configureServer(server) {
    const listener = getRequestListener(async (req) => {
      const { handleRequest } = (await server.ssrLoadModule("/src/worker/fetch.ts")) as typeof import("./src/worker/fetch");
      return handleRequest(req);
    });
    server.middlewares.use((req, res, next) => {
      if (!req.url?.startsWith("/api/")) return next();
      void listener(req, res);
    });
  },
});

export default defineConfig({
  plugins: [react(), tailwindcss(), apiDevServer()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src/web"),
      "@shared": path.resolve(import.meta.dirname, "src/shared"),
    },
  },
  build: { outDir: "dist", emptyOutDir: true },
});
