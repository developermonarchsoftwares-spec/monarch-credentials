#!/usr/bin/env node
// Creates (or resets) a Super Admin in the database named by TURSO_DATABASE_URL (.env). Cross-platform.
//
//   node scripts/create-admin.mjs --email you@example.com --name "Your Name" --password "8+ chars"
//
// Environment variables ADMIN_EMAIL / ADMIN_NAME / ADMIN_PASSWORD also work, and missing values are prompted for.
// The password is hashed here (PBKDF2-SHA256, 100k iterations); only the hash is sent to the database.
// To create the first admin in production, run it with the production TURSO_DATABASE_URL / TURSO_AUTH_TOKEN,
// or with --cloudflare to write to the Cloudflare D1 database instead (`npm run admin:create:cloudflare`).
import { webcrypto as crypto } from "node:crypto";
import readline from "node:readline/promises";
import { openClient } from "./lib/db.mjs";

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
};

const ask = async (question, fallback) => {
  if (fallback) return fallback;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question(question)).trim();
  rl.close();
  return answer;
};

const fail = (message) => {
  console.error(`\nError: ${message}`);
  process.exit(1);
};

const email = (await ask("Admin email: ", arg("email") ?? process.env.ADMIN_EMAIL)).toLowerCase();
const name = await ask("Admin name: ", arg("name") ?? process.env.ADMIN_NAME);
const password = await ask("Password (8+ characters, shown as you type): ", arg("password") ?? process.env.ADMIN_PASSWORD);

if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail("That email address is not valid.");
if (!name) fail("Name is required.");
if (password.length < 8) fail("Password must be at least 8 characters.");

const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: 100000 }, key, 256));
const b64 = (u) => Buffer.from(u).toString("base64");
const hash = `pbkdf2-sha256$100000$${b64(salt)}$${b64(bits)}`;

if (process.argv.includes("--cloudflare")) {
  // Cloudflare D1 (see wrangler.jsonc): same statements, sent with `wrangler d1 execute --remote`.
  // Only the hash leaves this machine; the temporary SQL file is deleted afterwards.
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, rmSync, writeFileSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const path = await import("node:path");
  const q = (s) => `'${String(s).replaceAll("'", "''")}'`;
  const sql = [
    `INSERT INTO users (email, name, password_hash) VALUES (${q(email)}, ${q(name)}, ${q(hash)})
     ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, name = excluded.name, is_active = 1, deleted_at = NULL;`,
    `INSERT OR IGNORE INTO user_roles (user_id, role_id)
     SELECT u.id, r.id FROM users u, roles r WHERE u.email = ${q(email)} AND r.key = 'super_admin';`,
    `DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ${q(email)});`,
    `INSERT INTO audit_logs (user_email, action, entity_type, entity_id, details) VALUES (${q(email)}, 'user.bootstrap', 'user', ${q(email)}, '{"role":"super_admin"}');`,
  ].join("\n");
  const dir = mkdtempSync(path.join(tmpdir(), "monarch-admin-"));
  const file = path.join(dir, "admin.sql");
  try {
    writeFileSync(file, sql);
    execFileSync("npx", ["wrangler", "d1", "execute", "monarch-credentials", "--remote", `--file=${file}`, "--yes"], {
      stdio: ["ignore", "ignore", "inherit"],
      shell: process.platform === "win32",
    });
  } catch {
    fail("wrangler d1 execute failed (see above). Are you signed in (`npx wrangler login`) and has `npm run db:migrate:cloudflare` run?");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  console.log(`\nSuper Admin ready: ${email} (Cloudflare D1 monarch-credentials)`);
  process.exit(0);
}

const { client, target } = openClient();
try {
  // Idempotent: re-running with the same email resets that user's password and re-assigns Super Admin.
  await client.batch(
    [
      {
        sql: `INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)
              ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, name = excluded.name, is_active = 1, deleted_at = NULL`,
        args: [email, name, hash],
      },
      {
        sql: `INSERT OR IGNORE INTO user_roles (user_id, role_id)
              SELECT u.id, r.id FROM users u, roles r WHERE u.email = ? AND r.key = 'super_admin'`,
        args: [email],
      },
      { sql: "DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE email = ?)", args: [email] },
      {
        sql: `INSERT INTO audit_logs (user_email, action, entity_type, entity_id, details) VALUES (?, 'user.bootstrap', 'user', ?, '{"role":"super_admin"}')`,
        args: [email, email],
      },
    ],
    "write",
  );
} catch (e) {
  fail(`${e instanceof Error ? e.message : e}\n(Have you run \`npm run db:migrate\` against ${target}?)`);
}
console.log(`\nSuper Admin ready: ${email} (${target})`);
client.close();
