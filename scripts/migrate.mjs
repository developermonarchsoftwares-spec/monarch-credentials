#!/usr/bin/env node
// Applies the SQL files in migrations/ (in name order) to the database in TURSO_DATABASE_URL.
// Already-applied files are skipped (tracked in the _migrations table), so it is safe to re-run.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { openClient } from "./lib/db.mjs";

const { client, target } = openClient();
const dir = path.resolve(import.meta.dirname, "..", "migrations");

await client.execute("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))");
const done = new Set((await client.execute("SELECT name FROM _migrations")).rows.map((r) => String(r[0])));

let applied = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
  if (done.has(file)) continue;
  console.log(`Applying ${file} to ${target} ...`);
  try {
    await client.executeMultiple(readFileSync(path.join(dir, file), "utf8"));
    await client.execute({ sql: "INSERT INTO _migrations (name) VALUES (?)", args: [file] });
    applied++;
  } catch (e) {
    console.error(`\nMigration ${file} failed: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
console.log(applied ? `Done. Applied ${applied} migration(s).` : "Database is already up to date.");
client.close();
