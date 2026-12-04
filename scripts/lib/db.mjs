// Shared helpers for the maintenance scripts: load .env and open the libSQL database.
import { createClient } from "@libsql/client";
import { existsSync, readFileSync } from "node:fs";

/** Minimal .env loader (KEY=value, # comments, optional quotes). Real environment variables win. */
export const loadEnv = (file = ".env") => {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m || line.trimStart().startsWith("#")) continue;
    const value = m[2].replace(/^(['"])(.*)\1$/, "$2");
    process.env[m[1]] ??= value;
  }
};

export const openClient = () => {
  loadEnv();
  const url = process.env.TURSO_DATABASE_URL?.trim();
  if (!url) {
    console.error("TURSO_DATABASE_URL is not set. Add it to .env (local: file:local.db) or export it. See docs/DEPLOYMENT.md.");
    process.exit(1);
  }
  const target = url.startsWith("file:") ? `local file ${url.slice(5)}` : url;
  return { client: createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN?.trim() || undefined }), target };
};
