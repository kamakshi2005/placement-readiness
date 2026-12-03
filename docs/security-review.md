# Security review (Phase 6, 2026-12-03)

What was checked, what was fixed, and what remains. Scope: the server API, the client, the repository and its
history, and the planned deployment (Vercel + Render + Atlas).

## Fixed or added in Phase 6
| Area | Before | Now |
|---|---|---|
| Dependencies | server: 4 advisories, 3 high (mongoose prototype pollution / sanitizeFilter, body-parser, ws, qs); client: react-router high | `npm audit --omit=dev`: **0** in both (mongoose 8.24.12, express 4.22.3, react-router-dom 7.18.7, vite 6.4.6). CI fails on new high advisories |
| Login token | JWT in localStorage (readable by any script on the page) | **httpOnly** cookie, `SameSite=Strict`, `Secure` in production, path `/api`; never in a response body |
| CSRF | n/a (bearer header) | Cookie is SameSite=Strict, **and** every state-changing request needs `X-Requested-With: fetch` (forces a CORS preflight cross-site, and the API allows no CORS) **and** an allowed `Origin` if one is sent. Tested |
| Security headers | none | helmet on the API (CSP `default-src 'none'`, nosniff, frame-ancestors none, …); CSP + headers for the client in `client/vercel.json`; `x-powered-by` off |
| Rate limits | none | login/signup 20 per 15 min per IP; demo accounts 5 per day per IP; AI-triggering routes 60 per hour per user; API 1500 per 15 min per IP; demo answers 10 per day per IP |
| Injection | values coerced with `String()`/`Number()` | plus: request bodies / query strings with keys starting with `$` or containing `.` are rejected (400). Tested with `{ email: { $ne: null } }` |
| Sign-up | open | invite code (`SIGNUP_CODE`, constant-time compare); sign-up still always creates a student |
| JWT secret | required | required, and ≥ 32 characters in production (start-up check) |
| Long AI requests | held HTTP requests for up to ~100 s | background jobs; requests return at once |
| Personal data | no way to delete it | "Delete my data" (analyses incl. redacted resume text, interviews, answers, evaluations, mastery, jobs; account optional); item statistics recomputed afterwards. Data notice on the upload page |
| Demo | n/a | per-visitor temporary accounts with fictional data, deleted after 24 h; demo IPs stored only as keyed hashes (expire after 2 days) |

### Decision: input check instead of Mongoose's global `sanitizeFilter`
The plan said to turn on `sanitizeFilter`. But that option also wraps the app's **own** operator filters (`$exists`,
`$in`, `$ne`, …), so every internal query would need `mongoose.trusted()`. That is a large, error-prone change.
Instead, a middleware rejects operator-shaped keys in all request input, and the controllers coerce every value they
use. Both are covered by tests.

## Checks run (results)
- **Git history secret scan:** all 17 commits at the time of the scan, all branches, every added line.
  - Patterns searched:
    - Google API keys (`AIza…`);
    - MongoDB URIs with credentials;
    - private keys;
    - GitHub, OpenAI, Slack and AWS tokens;
    - `JWT_SECRET` / `GEMINI_API_KEY` / `MONGO_URI` / `ADMIN_PASSWORD` / `SIGNUP_CODE` assignments with a value;
    - high-entropy strings (lockfile integrity hashes excluded).
  - File names: `.env`, keys, credentials.
  - Result: **no findings.** The only env file ever committed is `server/.env.example`, which has empty values.
- **Real personal data in the repository** (fixtures, caches, test data, evaluation sets):
  - Recorded AI fixtures contain only scoring, embedding and evaluation calls: generic technical and HR questions,
    with answers written by the AI for testing.
  - There are no skill-extraction fixtures (the only call that sees resume text), no project questions, and no
    PDFs or documents in the history.
  - E-mail addresses in the history are test addresses only (`@example.test`, `@demo.invalid`).
  - `LlmCache` (cached extraction results) lives only in the database, not in the repository.
  - Result: **no real resume text found.**
- **Commit author e-mail:** every commit carries the author's personal e-mail address. It becomes public with the
  repository. That is normal for GitHub, but it can be avoided for future commits with GitHub's `noreply` address.
- **Client bundle:** CI greps the built files for key, URI and secret patterns.
- **Database user:** the user in the local `.env` has the role **`atlasAdmin`**, which is far more than the app needs.
  Production must use a separate user with **`readWrite` on `placement-readiness-prod` only** (see
  [deploy.md](deploy.md)).

## Remaining risks (accepted or for later)
- **Dev-only advisory:** `minimatch` inside `nodemon` (the local file watcher; moderate). The latest nodemon still
  ships it. It is not in production.
- **Atlas network access `0.0.0.0/0`:** required because Render's free tier has no fixed IP. Protection rests on a
  strong password and a least-privilege user.
- **Redaction is regex-based:** unusual phone or e-mail formats can slip through. The text then goes to Gemini's
  free tier, which may use it; the upload page says so.
- **Rate limits are per server process, in memory:** they reset when the server restarts or sleeps. Demo answers
  are the exception: they are counted in MongoDB.
- **`TRUST_PROXY_HOPS=2`** is an assumption about Vercel → Render. If it is wrong, per-IP limits see the proxy IP
  (too strict for everyone) or a spoofable header. Check it after deployment.
- **Vercel preview deployments** have other origins, so the CSRF origin check rejects them unless they are added to
  `CLIENT_URL`.
- **Admin account:** seeded with `npm run seed:admin`. Use a long random password on the deployment.
