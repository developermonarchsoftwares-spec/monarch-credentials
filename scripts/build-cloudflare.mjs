#!/usr/bin/env node
// Adds dist/_headers for Cloudflare Workers Static Assets: the same security headers the Vercel
// build sets (scripts/build-vercel.mjs). Run after `vite build` (see `npm run deploy:cloudflare`).
import { existsSync, writeFileSync } from "node:fs";
import path from "node:path";

const dist = path.join(process.cwd(), "dist");
if (!existsSync(path.join(dist, "index.html"))) {
  console.error("dist/index.html not found. Run `vite build` first.");
  process.exit(1);
}

const headers = `/*
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
/assets/*
  Cache-Control: public, max-age=31536000, immutable
`;

writeFileSync(path.join(dist, "_headers"), headers);
console.log("Cloudflare output ready: dist/_headers written");
