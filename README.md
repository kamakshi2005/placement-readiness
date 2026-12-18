# Adaptive Interview-Prep Engine

![CI](https://github.com/kamakshi2005/placement-readiness/actions/workflows/ci.yml/badge.svg)

**Live demo:** _link added after deployment_ · **Try the demo** button on the login page (no sign-up; your own
temporary copy of fictional data, deleted after 24 h) · **Demo video:** _link added after recording_

AI mock interviews and resume–JD matching already exist. This project is about the part they skip: **measurement**.
- Every score is backed by evidence: the exact words in the answer that earned or lost marks.
- Every score says how certain it is.
- Each skill's mastery is tracked as a probability.
- The next question is the one that tells us the most.
- A pre-registered simulation study checks whether all of this beats a fixed interview, and reports the parts that
  did not.

## What's new here
| | What it does | How |
|---|---|---|
| **Evidence-grounded scores** | Highlights the spans of the answer behind each mark (green / amber / red, with reasons) | Rubric scoring by an LLM; every quote is verified against the answer (exact → normalised → fuzzy), unverifiable quotes are dropped |
| **Uncertainty-aware scoring** | "62, range 58–66", plus a confidence value; ambiguous answers are flagged | 2 independent runs on **different models** with different rubric wordings; a 3rd run only on disagreement |
| **Bayesian skill mastery** | P(mastered) per skill with a range, and a "why" log of every answer that moved it | Knowledge tracing with continuous evidence (score likelihoods), difficulty-aware guess/slip, tempered by scoring confidence |
| **Adaptive questions** | Assessment picks the most informative question; practice picks the weakest skill at a level you can just manage | Expected information gain × job importance; "Why this question?" shown for every pick |
| **Confirmed mastery** | Above 95 % a skill is only "likely mastered" until one hard confirming question (next practice session) keeps it there | Added after the simulation showed lucky streaks locking in |
| **Follow-ups and hints** | Probing follow-ups on what you actually wrote; in practice an optional hint + second attempt | Time-boxed (≤ 15 s), code-checked so a follow-up never gives the answer away |
| **Placement Journey** | Four rounds: resume analysis, aptitude (8 topics, no AI at runtime), technical (lesson-first practice), HR (guide cards, typed answers, feedback and a second try) | Readiness = the **equal-weighted mean** of the rounds you have practised (see below) |

**Readiness weighting (a design choice, not a measured fact).** Readiness is the plain mean of the practised rounds, so
Aptitude, Technical and HR count equally once each has data. Real placement drives weigh rounds differently (and
sometimes eliminate at each round), and no data here says what the right weights are; equal weights are simply the
most transparent choice. HR currently counts for nothing: its AI scoring failed one of its pre-set checks (see the
limitations), so HR is practice with feedback only until that is fixed.

## Does it work? A pre-registered simulation study
The study used synthetic students with a known true skill, 5000 per world:
- one world that matches the engine's assumptions;
- 10 deliberately wrong worlds: wrong difficulty labels, wrong score curves, a lenient scorer, wrong priors,
  good and bad days.

Six success criteria were committed **before any simulation code existed**. **2 passed and 4 failed**, and all six
are reported.

| Criterion | Result |
|---|---|
| P1: adaptive assessment beats the best fixed order | **PASS**: after 10 questions, a third less error (Brier −31 %, 95 % CI 29–34 %); all 5 skills decided in 10 instead of 14 questions (median) |
| P2: never meaningfully worse when the model is wrong | **PASS**: worst case +0.003 Brier (margin 0.005) |
| P3: false mastery ≤ 5 % and ≤ 2 points above the baseline | **FAIL**: 5.0 % with a lenient scorer, because stopping at 95 % locks in lucky streaks. *Fixed afterwards* by a confirmation rule; in exploratory re-runs, false "mastered" labels fall to 2.4 % (within both limits in all 11 worlds) |
| P4: practice with hint + retry teaches more | **FAIL**: retries use question slots; no extra learning under a flat learning model |
| P5: per-question difficulty estimated from answers beats the labels | **FAIL**: the pre-registered estimator was biased; it only helps when labels are systematically wrong |
| P6: discounting hinted answers never hurts | **FAIL** in 1 of 9 cells (a tie where a win was required) |

![Robustness](docs/results/phase5/2-robustness-brier-by-scenario.svg)
![False mastery](docs/results/phase5/3-false-mastery-by-scenario.svg)

Full write-up, charts, exploratory analyses and limitations:
[docs/results/phase5-simulation.md](docs/results/phase5-simulation.md). Hint + retry stays an optional offer for
motivation; the simulation did not show a learning benefit.

## Architecture
```mermaid
flowchart LR
  B[Browser<br/>React + Vite] -->|"/api/* (same origin, httpOnly cookie)"| V[Vercel<br/>static site + rewrite]
  V --> R[Render<br/>Express API]
  R --> M[(MongoDB Atlas<br/>data + job queue)]
  R --> W[In-process worker<br/>claims jobs from MongoDB]
  W --> G[Gemini API<br/>flash: extraction, questions<br/>lite: scoring, judge, follow-ups]
  W --> M
```
- **All AI work runs as durable jobs** in MongoDB (atomic claim, lease, backoff, quota waiting).
  - A request never waits for the AI: the page shows progress and polls.
  - Jobs survive restarts and the free host's sleep.
- **One AI service** (`server/src/services/llm.js`):
  - task-based model routing with fallbacks;
  - per-model pacing and daily-quota tracking;
  - record/replay for tests, so CI needs no API key.

## Tech stack
React 18, Vite, Tailwind CSS, React Router · Node.js 20, Express 4, Mongoose 8, MongoDB Atlas · Gemini API (free
tier) · node:test, supertest, mongodb-memory-server · GitHub Actions · Vercel + Render.

## Tests and CI
- `npm test` in `server/`: 146 unit, replay and API tests. They run against an in-memory MongoDB with recorded AI
  answers, so no quota and no keys are used.
- CI on every push:
  - server tests with coverage;
  - a simulation smoke run;
  - client build plus a secret check on the bundle;
  - `npm audit` for production dependencies.

## Run locally
```powershell
cd server; npm install; copy .env.example .env; npm run dev   # http://localhost:5000/api/health
cd client; npm install; npm run dev                          # http://localhost:5173
```
Fill `server/.env`: `MONGO_URI`, `JWT_SECRET`, `GEMINI_API_KEY`. Deployment: [docs/deploy.md](docs/deploy.md).
Security notes: [docs/security-review.md](docs/security-review.md).

## Limitations (honest list)
- The simulation uses synthetic students. It shows robustness to known kinds of error, not validity with real
  students; no real-student study has been done.
- Scores come from lite LLMs:
  - they agree with expected quality (Spearman 0.89–0.94 on a validation set);
  - they can still be wrong, which is why ranges and confidence are shown.
- The free AI tier allows about one new resume analysis per day for the whole deployment. Signing up needs an
  invite code; the demo works without one.
- Resume text, with contact details removed by regex, is sent to Google's Gemini free tier, which may use it.
  Users can delete their data at any time.
- Years of experience and soft skills are not considered.
- HR answers are scored by the same kind of lite models. Their check (pre-set pass rule, fictional answers) passed
  7 of 8 criteria and failed one: the judge sometimes wrote its own comments where a quote from the answer belonged
  (429 of 434 quotes verified, 100 % required). HR is therefore practice only, not counted in readiness. Strong
  answers all scored exactly 100 (a ceiling), and no check can tell whether a story is true.

The project log with every design decision is in [CLAUDE.md](CLAUDE.md).
