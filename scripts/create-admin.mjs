#!/usr/bin/env node
// Creates (or resets) a Super Admin in the database named by TURSO_DATABASE_URL (.env). Cross-platform.
//
//   node scripts/create-admin.mjs --email you@example.com --name "Your Name" --password "8+ chars"
//
// Environment variables ADMIN_EMAIL / ADMIN_NAME / ADMIN_PASSWORD also work, and missing values are prompted for.
// The password is hashed here (PBKDF2-SHA256, 100k iterations); only the hash is sent to the database.
// To create the first admin in production, run it with the production TURSO_DATABASE_URL / TURSO_AUTH_TOKEN.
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
