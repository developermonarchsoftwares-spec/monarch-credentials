#!/usr/bin/env node
// Packages the app for Vercel using the Build Output API (v3). Run after `vite build` (see `npm run build`).
//
//   .vercel/output/static/               the built React app (from dist/)
//   .vercel/output/functions/api.func/   the Hono API bundled into one self-contained ESM file
//   .vercel/output/config.json           routes: static files, /api/* -> function, everything else -> SPA
//
// The bundle is built here, so Vercel never has to compile TypeScript or resolve extensionless ESM imports.
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const root = process.cwd();
const out = path.join(root, ".vercel", "output");
const fn = path.join(out, "functions", "api.func");

if (!existsSync(path.join(root, "dist", "index.html"))) {
  console.error("dist/index.html not found. Run `vite build` first (or use `npm run build`).");
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });
cpSync(path.join(root, "dist"), path.join(out, "static"), { recursive: true });

await build({
  entryPoints: [path.join(root, "src", "worker", "vercel.ts")],
  outfile: path.join(fn, "index.mjs"),
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  minify: true,
  legalComments: "none",
  logLevel: "warning",
  // The native SQLite client is for local development only; production uses the pure-JS HTTP client.
  external: ["@libsql/client/node"],
  // Some bundled CommonJS dependencies call require() for Node built-ins.
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});

writeFileSync(
  path.join(fn, ".vc-config.json"),
  JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, maxDuration: 30 }, null, 2),
);
// Package type must be "module" next to the .mjs entry for Node to treat it as ESM consistently.
writeFileSync(path.join(fn, "package.json"), JSON.stringify({ type: "module" }));

const security = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "content-security-policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
};

writeFileSync(
  path.join(out, "config.json"),
  JSON.stringify(
    {
      version: 3,
      routes: [
        // Security headers for every page and asset. The API sets its own headers in src/worker/index.ts.
        { src: "/((?!api(?:/|$)).*)", headers: security, continue: true },
        { src: "/assets/(.*)", headers: { "cache-control": "public, max-age=31536000, immutable" }, continue: true },
        { handle: "filesystem" },
        { src: "/api(?:/.*)?", dest: "/api" },
        { src: "/(.*)", dest: "/index.html" },
      ],
    },
    null,
    2,
  ),
);

const size = (readFileSync(path.join(fn, "index.mjs")).length / 1024 / 1024).toFixed(2);
console.log(`Vercel output ready: .vercel/output (function bundle ${size} MB)`);
