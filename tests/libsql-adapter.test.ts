import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createClient, type Client } from "@libsql/client/node";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { wrapClient } from "../src/worker/lib/libsql-d1";
import { audit, auditIfChanged, isUniqueViolation, rateLimit } from "../src/worker/lib/db";

// Runs the real migrations on a real libSQL database file and checks the D1-compatible adapter's semantics.
let dir: string;
let client: Client;
let db: D1Database;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "monarch-libsql-"));
  client = createClient({ url: `file:${path.join(dir, "test.db")}` });
  await client.execute("PRAGMA foreign_keys = ON");
  const migrations = path.resolve(__dirname, "../migrations");
  for (const f of readdirSync(migrations).filter((n) => n.endsWith(".sql")).sort()) await client.executeMultiple(readFileSync(path.join(migrations, f), "utf8"));
  db = wrapClient(client);
});
afterEach(() => {
  client.close();
  try {
    rmSync(dir, { recursive: true, force: true });
  } catch {
    // Windows keeps the native SQLite file locked until the process exits; the OS temp dir cleans it up.
  }
});

describe("libSQL D1 adapter", () => {
  it("first / all / run return D1-shaped results", async () => {
    const one = await db.prepare("SELECT slug, name FROM issuers WHERE slug = ?").bind("placements").first<{ slug: string; name: string }>();
    expect(one).toEqual({ slug: "placements", name: "Monarch Placements" });
    expect(await db.prepare("SELECT 1 FROM issuers WHERE slug = ?").bind("nope").first()).toBeNull();
    const all = await db.prepare("SELECT slug FROM issuers ORDER BY id").all<{ slug: string }>();
    expect(all.results.map((r) => r.slug)).toEqual(["placements", "softwares"]);
    const run = await db.prepare("UPDATE issuers SET tagline = ? WHERE slug = ?").bind("x", "softwares").run();
    expect(run.meta.changes).toBe(1);
  });

  it("returns COUNT/SUM as numbers and supports INSERT ... RETURNING", async () => {
    const n = await db.prepare("SELECT COUNT(*) AS n, SUM(can_write) AS w FROM roles").first<{ n: number; w: number }>();
    expect(n).toEqual({ n: 4, w: 3 });
    const row = await db.prepare("INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?) RETURNING id").bind("a@b.in", "A", "h").first<{ id: number }>();
    expect(row?.id).toBeGreaterThan(0);
  });

  it("batch is atomic: a failing statement rolls everything back", async () => {
    await db.prepare("INSERT INTO users (email, name, password_hash) VALUES ('dup@x.in', 'D', 'h')").run();
    await expect(
      db.batch([
        db.prepare("INSERT INTO issuers (slug, name) VALUES (?, ?)").bind("temp", "Temp"),
        db.prepare("INSERT INTO users (email, name, password_hash) VALUES ('dup@x.in', 'D2', 'h')"),
      ]),
    ).rejects.toSatisfy(isUniqueViolation);
    expect(await db.prepare("SELECT 1 FROM issuers WHERE slug = 'temp'").first()).toBeNull();
  });

  it("changes() and last_insert_rowid() work across statements in a batch", async () => {
    const [ins, , audited] = await db.batch<{ id: number }>([
      db.prepare("INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?) RETURNING id").bind("u@x.in", "U", "h"),
      db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (last_insert_rowid(), (SELECT id FROM roles WHERE key = ?))").bind("viewer"),
      auditIfChanged(db, { userId: 1, userEmail: "x", action: "t.a", entityType: "t", entityId: "1" }),
    ]);
    expect(ins?.results[0]?.id).toBeGreaterThan(0);
    expect(audited?.meta.changes).toBe(1);
    expect(await db.prepare("SELECT COUNT(*) AS n FROM user_roles").first<{ n: number }>()).toEqual({ n: 1 });
    // A no-op update must not write an audit row.
    await db.batch([
      db.prepare("UPDATE issuers SET tagline = 'a' WHERE slug = 'nope'"),
      auditIfChanged(db, { userId: 1, userEmail: "x", action: "t.noop", entityType: "t", entityId: "1" }),
    ]);
    expect(await db.prepare("SELECT 1 FROM audit_logs WHERE action = 't.noop'").first()).toBeNull();
  });

  it("read-only batches work and audit()/rateLimit() helpers run on libSQL", async () => {
    const [a, b] = await db.batch<{ n: number }>([db.prepare("SELECT 1 AS n"), db.prepare("SELECT 2 AS n")]);
    expect([a?.results[0]?.n, b?.results[0]?.n]).toEqual([1, 2]);
    await audit(db, { userId: null, userEmail: "z@z.in", action: "t.audit", details: { ok: true } }).run();
    expect((await db.prepare("SELECT details FROM audit_logs WHERE action = 't.audit'").first<{ details: string }>())?.details).toBe('{"ok":true}');
    expect(await rateLimit(db, "t", 2, 60)).toBe(true);
    expect(await rateLimit(db, "t", 2, 60)).toBe(true);
    expect(await rateLimit(db, "t", 2, 60)).toBe(false);
  });

  it("enforces foreign keys", async () => {
    await expect(db.prepare("INSERT INTO user_roles (user_id, role_id) VALUES (999, 1)").run()).rejects.toThrow(/FOREIGN KEY/i);
  });
});
