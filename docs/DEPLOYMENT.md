# Deployment (Vercel + Turso)

The app is a static React build plus one serverless function (`/api/*`, Hono on the Vercel Node.js runtime). Data lives in a **Turso** (libSQL, SQLite-compatible) database. `npm run build` produces everything Vercel needs in `.vercel/output` (Build Output API), so there is no per-platform configuration beyond the environment variables below.

> Pricing and limits for Vercel and Turso change; check their pricing pages before launch. Nothing here was verified against a live Vercel account from the build environment.

## 1. Create the Turso database
Install the Turso CLI (https://docs.turso.tech/cli/installation) and sign in, then:
```bash
turso db create monarch-credentials
turso db show monarch-credentials --url        # -> libsql://monarch-credentials-<org>.turso.io
turso db tokens create monarch-credentials     # -> the auth token
```
Pick a database region close to the region your Vercel functions run in (default `iad1`; change under Project Settings → Functions).

## 2. Apply migrations and create the first admin
From your machine, pointed at the production database (values only live in this shell session):
```powershell
$env:TURSO_DATABASE_URL = "libsql://monarch-credentials-<org>.turso.io"
$env:TURSO_AUTH_TOKEN   = "<token>"
npm run db:migrate
npm run admin:create        # prompts for email, name and password
```
```bash
# macOS / Linux
export TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=...
npm run db:migrate && npm run admin:create
```
The password is hashed locally; only the hash reaches the database. `db:migrate` is safe to re-run; it applies only new files from `migrations/`.

## 3. Environment variables (Vercel → Project → Settings → Environment Variables)
| Name | Required | Purpose |
|---|---|---|
| `TURSO_DATABASE_URL` | yes | `libsql://…` URL from step 1. |
| `TURSO_AUTH_TOKEN` | yes | Token from step 1. Mark as **Sensitive**. |
| `IP_HASH_SALT` | yes | Secret salt for hashing IPs (rate limits, verification events). `openssl rand -hex 32`. Mark as **Sensitive**. |
| `PUBLIC_BASE_URL` | recommended | Origin used in QR codes, PDFs and share links, e.g. `https://verify.monarchplacements.in`. If unset, the project's production `*.vercel.app` URL is used. **Set it before issuing real certificates**: printed QR codes cannot be changed afterwards. |

Add them for Production (and Preview if you want preview deployments to work; use a separate Turso database for Preview so test data never mixes with real credentials). Nothing secret is bundled into the frontend.

## 4. Deploy
1. Push the repository to GitHub.
2. Vercel → Add New → Project → import the repo. `vercel.json` already sets the framework to "Other", install `npm ci` and build `npm run build`. Do not set an Output Directory.
3. Add the environment variables, then deploy.

Or with the CLI: `npx vercel` (preview) and `npx vercel --prod`. To build exactly what Vercel builds, run `npx vercel build` locally.

### What the build does
`tsc --noEmit` → `vite build` (React app to `dist/`) → `scripts/build-vercel.mjs`, which copies `dist/` to `.vercel/output/static`, bundles the API into one self-contained file (`.vercel/output/functions/api.func/index.mjs`) and writes the routing and security-header config (`config.json`). Routes: static files first, then `/api/*` to the function, everything else to the SPA (`index.html`).

## 5. Smoke test on the `*.vercel.app` URL
Home loads; `/certificate/MPS-2026-ZZZZZZZZ` shows "Credential not found"; `/admin/login` works; response headers include `Content-Security-Policy`; issue, publish and download a test certificate, then check the QR code's URL.

## 6. Custom domain `verify.monarchplacements.in`
Vercel → Project → Settings → Domains → Add `verify.monarchplacements.in`. Vercel shows the DNS record to create (for a subdomain, normally a CNAME). Add exactly that record at your DNS provider (GoDaddy); nameservers do not need to move. TLS certificates are issued automatically. Then set `PUBLIC_BASE_URL=https://verify.monarchplacements.in` and redeploy.

## 7. Operations
- **Backups:** `turso db shell monarch-credentials .dump > backup.sql` on a schedule you control; Turso also offers point-in-time restore on paid plans (check your plan).
- **Rotating `IP_HASH_SALT`** only resets the rate-limit and verification-event grouping.
- **Users:** create and disable in **Admin → Users**. Disabling signs the user out immediately.
- **Logs:** Vercel → Project → Logs. Errors are generic to clients and detailed in the logs.
- **Local development:** see the README (`npm run setup`, `npm run dev`). The local database is the file `local.db`; it never touches production.
