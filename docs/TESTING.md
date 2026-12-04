# Testing report

Run: `npm test` (Vitest), `npm run typecheck`, `npm run build`.

## Automated (52 tests, all passing at time of writing)
API tests run the real SQL migrations through `node:sqlite` behind a small D1-compatible adapter (`tests/helpers/d1.ts`) and call the real Hono app. `tests/libsql-adapter.test.ts` (6) runs the production database adapter against a real libSQL file: result shapes, atomic batches, `changes()`/`last_insert_rowid()` across a batch, `RETURNING`, foreign keys and the rate-limit/audit helpers.
- **Unit** (`tests/unit.test.ts`, 15): ID format/uniqueness (20k draws)/normalisation, password hashing, validation rules, RBAC helpers, all four PDF templates, determinism, unusual/long names, QR matrix.
- **Authentication**: unauthenticated rejection; generic failure messages and audit; cookie flags; token not stored raw; CSRF and cross-origin blocking; logout; login rate limit; deactivation.
- **Issuance**: draft invisible; publish → public; signatory required; immutability; revoke needs a reason, double-revoke rejected, revoked page + PDF 410; PDF served and recorded once; audit trail order; DB-level ID uniqueness.
- **Authorisation**: cross-issuer create/revoke/read blocked and lists scoped; viewer read-only; user/audit routes Super-Admin only; issuer profile edits scoped; last Super Admin protection; user creation hashing.
- **Students**: duplicate email/name protection with explicit override, search, pagination, wildcard escaping, delete protection, markup rejected.
- **Public**: malformed/SQL-injection-style IDs, rate limiting, hashed IPs, masked exact-match name search, security headers, no PII in responses.
- **Dashboard**: real, issuer-scoped counts; safe sort/filter.

## Manual end-to-end (browser against `vite dev` with a local libSQL file)
Sign-in rejection and success, issuer setup, inline student creation, draft → publish → public verification → revoke, PDF download (rendered and visually inspected), dashboard with live data, 390 px mobile layout with no horizontal overflow. Screenshots were reviewed by hand.

## Not tested / not done
- No deployment to Vercel was performed (no account in this environment). The production bundle was smoke-tested locally against a libSQL file behind simulated proxy headers (login with Secure cookie, CSRF/origin checks, issue, publish, verify, PDF, revoke). The remote Turso HTTP client path and the custom domain are untested.
- No automated browser tests are committed; the Playwright run was manual.
- No load or PDF-CPU testing on Vercel's runtime.
- No accessibility audit beyond semantic markup, focus styles and ARIA labels.
