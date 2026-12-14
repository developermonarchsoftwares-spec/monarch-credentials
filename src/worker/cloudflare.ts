// Entry point for Cloudflare Workers (see wrangler.jsonc and docs/DEPLOYMENT.md, "Cloudflare").
// Static files are served by Workers Static Assets; only /api/* reaches this Worker.
// The Vercel entry point (vercel.ts) is unaffected.
import { app } from "./index";
import type { Env } from "./env";

/**
 * On Cloudflare the only trustworthy client IP is cf-connecting-ip, which Cloudflare always sets.
 * The app reads x-vercel-forwarded-for / x-real-ip / x-forwarded-for (src/worker/lib/db.ts),
 * which a client could send itself here, so replace them with Cloudflare's value.
 */
const withCloudflareClientIp = (req: Request): Request => {
  const headers = new Headers(req.headers);
  headers.delete("x-vercel-forwarded-for");
  headers.delete("x-forwarded-for");
  headers.delete("x-real-ip");
  const ip = req.headers.get("cf-connecting-ip");
  if (ip) headers.set("x-real-ip", ip);
  return new Request(req, { headers });
};

export default {
  fetch: (req: Request, env: Env): Response | Promise<Response> => app.fetch(withCloudflareClientIp(req), env),
};
