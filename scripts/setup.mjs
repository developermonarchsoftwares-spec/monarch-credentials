#!/usr/bin/env node
// One-command local setup, cross-platform:  npm run setup
//   npm run setup                 -> prompts for the admin email, name and password
//   npm run setup -- --defaults   -> admin@example.com / "Local Admin" / local-dev-password-123 (local use only)
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

const [major] = process.versions.node.split(".").map(Number);
if (major < 20) {
  console.error(`Node ${process.versions.node} is too old. Install Node 20 or newer (https://nodejs.org) and try again.`);
  process.exit(1);
}
if (!existsSync("node_modules")) {
  console.error("Dependencies are missing. Run `npm install` first.");
  process.exit(1);
}

const step = (title) => console.log(`\n▶ ${title}`);
const run = (args) => {
  const r = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (r.status !== 0) {
    console.error(`\nStep failed: node ${args.join(" ")}`);
    process.exit(r.status ?? 1);
  }
};

step("Local settings (.env)");
if (existsSync(".env")) console.log("  .env already exists, leaving it alone.");
else {
  writeFileSync(".env", `TURSO_DATABASE_URL=file:local.db\nIP_HASH_SALT=${randomBytes(24).toString("hex")}\n`);
  console.log("  Created .env with a local database (local.db) and a random IP_HASH_SALT.");
}

step("Database migrations");
run(["scripts/migrate.mjs"]);

step("Super Admin account");
const adminArgs = ["scripts/create-admin.mjs"];
if (process.argv.includes("--defaults")) {
  adminArgs.push("--email", "admin@example.com", "--name", "Local Admin", "--password", "local-dev-password-123");
}
run(adminArgs);

console.log("\n✔ Setup complete. Start the app with:  npm run dev   then open http://localhost:5173");
if (process.argv.includes("--defaults")) console.log("  Sign in at /admin/login with admin@example.com / local-dev-password-123");
