# Adaptive Interview-Prep Engine

JD-driven mock interviews with evidence-grounded, uncertainty-aware scoring, per-skill mastery tracking and adaptive question selection. Work in progress; see `CLAUDE.md` for the roadmap.

## What it does (so far)
- **Resume–JD analysis**: skills extracted and matched; gaps drive the interview.
- **Scoring with evidence and uncertainty**: each answer is scored 2–3 times by different models; the exact words that earned or lost marks are highlighted, and disagreement is shown as a score range.
- **Bayesian mastery per skill**: P(mastered) with an uncertainty range, updated after every scored answer.
- **Adaptive engine**: the next question is the most informative one (assessment) or the one best for learning (practice).
- **Follow-ups**: fixed interviews and assessments may ask one short probing follow-up about what you actually wrote (at most 3 per session).
- **Practice scaffolding**: a weak first attempt on a weak skill gets one hint and a second attempt. Simulation: success on weak skills rises from 41 % to about 71 %, but **much of that gain comes from the second attempt itself**: even with a useless hint it rises to 63 %. Hinted answers count as weaker evidence of mastery (half weight, and a good score is expected more often with a hint).

## Structure
- `client/` – React (Vite) + Tailwind CSS
- `server/` – Node.js + Express + MongoDB (Mongoose)

## Run locally
```bash
# terminal 1
cd server
npm install
copy .env.example .env
npm run dev

# terminal 2
cd client
npm install
npm run dev
```
Client: http://localhost:5173 · API: http://localhost:5000/api/health
