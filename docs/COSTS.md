# Operating costs and limits

> **Unverified.** Plans and limits change. Confirm current figures before launch:
> - https://vercel.com/docs/limits and https://vercel.com/pricing
> - https://turso.tech/pricing

| Resource | Where this app uses it | Watch for |
|---|---|---|
| Vercel static hosting / bandwidth | The React app (about 130 KB gzip of JS) and logos. | Bandwidth allowance on your plan. |
| Vercel Function invocations and duration | Every API call, and every PDF render and login (PBKDF2, 100k iterations). | The Hobby plan is for non-commercial use only; a commercial deployment needs Pro. Function duration is capped at 30 s in this project; PDFs and logins finish well under that. |
| Function bundle size | About 2.6 MB (includes embedded fonts, pdf-lib, the libSQL HTTP client). | Far below Vercel's function size limit. |
| Turso storage / rows read / rows written | Rows are small; certificates number in the thousands. Each lookup writes one `verification_events` row and a rate-limit counter. | Row-write allowance if public verification traffic is high. |
| Custom domain + TLS | Included with Vercel. | |

Expected cost at modest volume (hundreds of certificates, thousands of verifications a month): likely the cheapest paid Vercel plan if used commercially, plus Turso's free tier. A domain registration at GoDaddy is unchanged. No other paid services are used.
