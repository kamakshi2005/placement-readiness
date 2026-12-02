# Phase 6 plan: tests + CI, job queue, security, deployment, README, demo

Status: **awaiting approval** (2026-12-02). Section 9 lists the decisions for Kamakshi, with a recommended default
for each; approving the plan approves the defaults that are not changed.

## 1. Goal (in plain words)
Turn the working local app into something a recruiter can open, try in two minutes and trust:
- automated tests on every push;
- AI work that never holds an HTTP request for a minute;
- a security pass, including the npm audit;
- a live deployment with a ready-made demo account;
- a README written for recruiters, with the Phase 5 results;
- a script for a short demo video.

No new product features beyond what the roadmap says. Everything stays on free tiers. If any service asks for a
card or a paid plan, I stop and ask.

## 2. Where we start (checked today)
- **Tests:** 117 unit + replay tests (`npm test`, no AI quota, no database). No API-level tests, no CI.
- **Long AI work inside HTTP requests:**
  - analysis 30–100 s;
  - question generation 15–90 s;
  - adaptive per-answer scoring 5–20 s, up to ~60 s when a lite model hangs;
  - follow-up writing ≤ 15 s (time-boxed);
  - new bank items 15–90 s.
  
  Fixed-interview scoring already runs in the background, but in-process: it resumes after a restart via a
  15-minute timer.
- **Security:**
  - No rate limiting and no security headers (helmet).
  - CORS is a single origin from `CLIENT_URL`.
  - JWT is kept in localStorage.
  - `npm audit` on the server (production dependencies): **4 vulnerabilities, 3 high**: `mongoose` 8.0–8.24.6
    (prototype pollution, sanitizeFilter not applied), `body-parser` < 1.20.9, `ws` 8.0–8.22.2, `qs` (moderate).
  - Client: `react-router` 6.0–7.18.2 (high), plus build-only `esbuild` / `postcss-selector-parser` (moderate,
    development server only).
- **Deployment:** none. The client calls `/api/...` relative to its own origin (the Vite proxy in development).
- **Free-tier limits that shape the plan:**
  - Gemini flash 20 requests/day; this is about one new analysis + interview per day for the whole deployment.
  - Render free web services sleep after ~15 min idle: the first request takes ~1 min, and an in-process worker
    stops while asleep.
  - Render free has no fixed outbound IP, so Atlas must allow access from anywhere.

## 3. Tests and CI
- **API integration tests** (new dev dependencies: `supertest`, `mongodb-memory-server`):
  - auth (signup/login/me, roles, bad tokens);
  - analysis upload validation (PDF check, size limit);
  - interview flows (fixed + adaptive practice/assess, timer expiry, abandon, retry offer accept/decline, the
    confirmation question);
  - the mastery endpoint;
  - admin-only routes.
  
  They run against an in-memory MongoDB with `LLM_MODE=replay` (recorded fixtures; fictional data only), so CI
  needs **no API key and no Atlas**.
- **Job-queue tests:** claim/lease/retry/backoff, quota waiting, restart recovery.
- **GitHub Actions** (`.github/workflows/ci.yml`), on push and pull request:
  - server `npm ci` + `npm test` + coverage report (`node --test --experimental-test-coverage`);
  - client `npm ci` + `npm run build`;
  - `npm audit --omit=dev --audit-level=high` for both;
  - a `sim:study -- --quick` smoke run (~3 min) so the simulation code can't silently break.
  
  Private repos get 2000 free Actions minutes/month; one run is about 6 min.
- **Status badge** in the README.

## 4. Job queue for AI work
**Recommended: a MongoDB-backed queue with an in-process worker** (decision 1). It needs no new service, and jobs
survive restarts and Render's sleep: they are stored, and the worker picks them up on wake.
- `Job` model: `type`, `payload`, `status` (queued / running / done / failed / waiting_quota), `attempts`,
  `runAt`, `lockedUntil` (lease), `lastError`, `result`, timestamps.
- **Claim:** one atomic `findOneAndUpdate` (queued and `runAt` ≤ now, or an expired lease). The lease is renewed
  while running, so a crashed worker's job is retried after the lease runs out.
- **Retries:** exponential backoff, 3 attempts, then `failed` with the error shown to the user.
- **Quota:** a daily-quota error moves the job to `waiting_quota` with `runAt` = the next Pacific midnight. This
  reuses `aiQuota.js` and replaces the 15-minute timer.
- **Concurrency per job type** (scoring 3, generation 1). Per-model pacing stays in `llm.js`.
- **Moved to jobs:**
  1. resume–JD analysis: the upload returns at once, and the page shows progress;
  2. fixed-interview question generation;
  3. fixed-interview scoring (already background; now durable);
  4. adaptive per-answer scoring + the next-question choice: the submit returns at once, and the page polls
     `/current` until the feedback or next question is ready;
  5. new bank items;
  6. hint back-fill.
- **Stays in the request:** follow-up writing (already time-boxed to 15 s, and the interview waits for it by design).
- **Client:** a progress state with a plain message ("Scoring your answer… usually 5–20 s"), polling with backoff,
  and a clear failure message with "try again".
- **Admin page:** queue counts and the last failures.

## 5. Security review
- **Dependencies:**
  - upgrade `mongoose` (≥ the patched 8.x), `express`/`body-parser`, `ws`, `qs`, and client `react-router` (patched
    6.x); `vite`/`esbuild` only if the patched version needs no breaking change (development server only);
  - re-run `npm audit` and record the result in the report;
  - CI fails on new high-severity production advisories.
- **Mongo injection:** turn on `sanitizeFilter` (now effective after the upgrade) and check every `req.body`/`req.query`
  value that reaches a query.
- **HTTP hardening:**
  - `helmet` (security headers, content security policy);
  - `express-rate-limit`: login/signup (brute force), plus all AI-triggering routes per user and per IP (protects the
    shared daily quota);
  - request size limits (already: 1 MB JSON, 2 MB PDF);
  - `trust proxy` for Render.
- **Auth:**
  - JWT secret strength is checked at startup;
  - token expiry stays 7 days;
  - signup still always creates a student (unchanged).
  - Token storage: decision 5.
- **Secrets:**
  - a scan of the whole git history for keys and Mongo URIs (a pattern scan over `git log -p`);
  - environment variables only on Render;
  - nothing secret in the client bundle (checked on the built files).
- **Data:**
  - a notice on the upload page that resume text (with contact details removed) is sent to Google's Gemini free
    tier, which may use it;
  - the demo uses fictional data only;
  - the existing `@example.test` cleanup rules.
- **Admin:** role checks on every admin route (covered by tests); the admin account is seeded with a strong
  password on the deployment.
- **Output:** a short `docs/security-review.md` listing what was checked, what was fixed and what remains
  (e.g. regex-based redaction).

## 6. Deployment (Vercel + Render + Atlas)
- **Server on Render** (free web service, Node 20):
  - `npm ci` + `npm start`, health check `/api/health`;
  - environment variables: `MONGO_URI` (a separate `placement-readiness-prod` database in the existing M0 cluster),
    `JWT_SECRET`, `GEMINI_API_KEY`, `CLIENT_URL`, `LLM_MODE=live`, `FOLLOWUP_AFFECTS_MASTERY=false`.
- **Client on Vercel** (free hobby):
  - Vite build;
  - a **rewrite of `/api/*` to the Render URL**, so the browser only talks to the Vercel origin: no CORS changes in
    the client, and cookies would be same-origin if decision 5 changes.
  - Risk: Vercel's proxy may cut very long requests. Section 4 removes the long ones.
- **Atlas:**
  - network access must allow `0.0.0.0/0` (Render free has no fixed IP), so the database user gets
    least-privilege access to the prod database only, with a long random password;
  - M0 pauses after long inactivity: check before demos.
- **Cold starts:** the first request after ~15 min idle takes ~1 min. The client shows "Waking up the server…"
  instead of an error. Before a live demo, open the site once to wake it.
- **Kamakshi's steps (I cannot create accounts):**
  1. create or connect the Render and Vercel accounts to GitHub;
  2. create the prod database user in Atlas and allow 0.0.0.0/0;
  3. paste the environment variables.
  
  I will prepare `render.yaml`, `vercel.json`, a deploy checklist and a post-deploy smoke test, and check the live
  site in the browser.
- **Fast demo account:**
  - A "Try the demo" button on the login page signs in as a seeded demo student (no password typing).
  - The demo has a fictional resume and JD analysis, two completed interviews (one fixed, one adaptive) with scored
    answers, evidence highlights and mastery history, so everything is visible at once **without spending AI quota**.
  - In the demo, new analyses and fixed interviews (flash) are disabled with a short explanation. Adaptive practice
    and assessment on existing bank items stay possible (lite models only), with a per-day cap.
  - The demo data is created once live with a fictional resume (a few flash calls), saved as a seed file and
    restored by `npm run seed:demo` (no AI). It is reset by a nightly job so visitors' changes don't pile up.
  - Seed files contain fictional data only.

## 7. README for recruiters, and the demo video script
- **README** (top to bottom):
  - a one-paragraph pitch: the measurement layer, not "another AI mock interview";
  - the live demo link + demo button;
  - a 3-screenshot strip (evidence highlighting, "Why this question?", mastery with range);
  - "What's new here": evidence-grounded scores with uncertainty, Bayesian mastery, adaptive selection with
    confirmation;
  - **Phase 5 results**: the two charts, and the honest pass/fail table including the failures;
  - an architecture diagram (Mermaid, rendered by GitHub);
  - tech stack, tests/CI badge, how to run locally, limitations.
  
  Developer details move to `docs/` (CLAUDE.md stays as the project log).
- **Demo video script** `docs/demo-video-script.md`, 2–3 minutes, with a shot list, narration and timings:
  1. problem, 15 s;
  2. resume + JD → gaps, 20 s;
  3. adaptive question + "Why this question?", 25 s;
  4. answer → evidence highlights + score range, 30 s;
  5. mastery update + confirming question, 25 s;
  6. practice hint offer, 15 s;
  7. simulation results with the failures, 30 s;
  8. close, 10 s.
  
  Kamakshi records it (screen + voice). I check the script against the live site.

## 8. Build order and checks
1. Dependency upgrades + audit; then CI with the existing tests (a quick win; catches upgrade breakage).
2. API integration tests.
3. Job queue (server, then client polling), with tests.
4. Security hardening (helmet, rate limits, sanitizeFilter, notice), with tests.
5. Demo account + seed.
6. Deploy files + checklist. **Stop:** Kamakshi creates the accounts and pastes the secrets. Then I run the
   smoke test on the live site (signup with an `@example.test` account that is deleted afterwards, demo button,
   one adaptive practice answer).
7. README, screenshots, demo script.
8. Phase report.

Checks to pass:
- CI green;
- `npm audit --omit=dev` has no high advisories;
- no request on the live site waits > 15 s for AI work, except a follow-up by design;
- restarting the server mid-scoring loses nothing;
- the demo button works on a cold server within ~1 min;
- no secrets in history or bundle.

## 9. Decisions for Kamakshi (recommended first)
1. **Job queue:** MongoDB-backed in-process worker (recommended: free, no new service) / BullMQ + Redis
   (Upstash free tier; one more service and its limits).
2. **Who can sign up on the live site:** invite code (`SIGNUP_CODE`) + open demo button (recommended: protects the
   20 flash/day) / open signup / demo only.
3. **Atlas network access `0.0.0.0/0`** for Render free, with a least-privilege user + strong password
   (recommended; the only free option) / a paid fixed-IP setup.
4. **Make the GitHub repo public for recruiters?** Recommended **yes, after** the history secret scan and a check
   that the repo holds no real personal data. But it is your call, and per CLAUDE.md I will not do it without an
   explicit yes. Alternative: keep it private and share the live demo + README as a PDF.
5. **Token storage:** keep localStorage + a strict content security policy (recommended: least change; the
   rewrite keeps one origin) / httpOnly cookie (better against XSS token theft; more change: CSRF protection
   needed).
6. **"Delete my data" button** (account + resumes + interviews): not in the roadmap. Recommended **yes** for a
   public deployment that stores resume text; a small feature, but it needs your OK.
7. **Demo limits:** demo users can practise on bank items (lite only, ≤ 10 answers/day per visitor IP) and cannot
   start analyses or fixed interviews (recommended) / view-only demo.

## 10. Cost and quota
- Free tiers only: Render free, Vercel hobby, Atlas M0, GitHub Actions free minutes.
- AI quota:
  - a few flash calls once for the demo seed;
  - ~20–40 lite calls for live checks;
  - CI uses replay only.

## 11. Risks
- Render's sleep makes the first visit slow; recruiters may leave. Mitigation: the "waking up" message, plus the
  video and README screenshots as a fallback.
- Free-tier quotas are shared by every visitor: the invite code + demo seed keep the demo working, but a burst of
  real users would hit "daily AI limit reached" (shown as a clear message).
- Google may change the free-tier models or limits again (it happened twice); `llm.js` task routing makes a swap
  a config change.
- The Gemini free tier may use submitted data: the notice says so; the demo uses fictional data.

## 12. Out of scope
New product features (beyond decision 6 if approved); voice mode (stretch); paid tiers; real-student studies;
changing Phase 5 verdicts.
