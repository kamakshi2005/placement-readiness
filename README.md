# Adaptive Interview-Prep Engine

JD-driven mock interviews with evidence-grounded, uncertainty-aware scoring, per-skill mastery tracking and adaptive question selection. Work in progress; see `CLAUDE.md` for the roadmap.

## What it does (so far)
- **Resume–JD analysis**: skills extracted and matched; gaps drive the interview.
- **Scoring with evidence and uncertainty**: each answer is scored 2–3 times by different models; the exact words that earned or lost marks are highlighted, and disagreement is shown as a score range.
- **Bayesian mastery per skill**: P(mastered) with an uncertainty range, updated after every scored answer.
- **Adaptive engine**: the next question is the most informative one (assessment) or the one best for learning (practice).
- **Follow-ups**: fixed interviews and assessments may ask one short probing follow-up about what you actually wrote (at most 3 per session).
- **Practice scaffolding**: after a weak first attempt on a weak skill, the student is **offered** (can decline) one hint and a second attempt. It is offered for motivation; our simulation did not show a learning benefit. Success on weak skills rises from 41 % to about 71 %, but much of that comes from the second attempt itself (63 % even with a useless hint). Hinted answers count as weaker evidence of mastery (half weight, and a good score is expected more often with a hint).
- **Confirmed mastery**: a skill counts as mastered only after at least 2 unaided answers and one confirming (hard) question asked once it is above 95 % that keeps it there.

## Does it work? Simulation study (Phase 5)
Synthetic students with a known true skill, 5000 per world, in the correct world and in 10 deliberately wrong ones
(wrong difficulty labels, wrong score curves, wrong guess/slip, wrong priors, good/bad days). Six success criteria
were pre-registered before any simulation code existed; **2 passed, 4 failed**, and all six are reported.
- **Assessment works:** after 10 questions, adaptive selection has a third less error than the best fixed order
  (Brier −31 %, 95 % CI 29–34 %), and it is never meaningfully worse in any wrong world.
- **But:** stopping at 95 % let lucky streaks lock in: false mastery reached 5 % when the scorer was more lenient
  than assumed (a pre-registered FAIL). A confirmation rule was added afterwards (≥ 2 unaided answers + one hard
  confirming question). In an exploratory re-run it cut this to 1.9 %, at the cost of some efficiency (lead over
  the best fixed order 31 % → 21 %).
- **Practice and per-question calibration did not pass:** hint + retry does not produce more learning under a flat
  learning model, and estimating each question's difficulty from answers only helps when labels are
  systematically wrong.

![Robustness](docs/results/phase5/2-robustness-brier-by-scenario.svg)
![False mastery](docs/results/phase5/3-false-mastery-by-scenario.svg)

Hint + retry in practice is offered for motivation (it can be declined); our simulation did not show a learning
benefit. Full write-up, charts and limitations: [docs/results/phase5-simulation.md](docs/results/phase5-simulation.md).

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
