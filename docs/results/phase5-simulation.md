# Phase 5: simulation study, results

**Run:** 2026-12-02, `npm run sim:study` (24 min, no AI calls). Results file:
`server/eval/sim/results/phase5-2026-12-02.json`. Pre-registration: `server/eval/sim/preregistration.json`,
committed in `e458118` before any simulation code existed, and unchanged since. Simulation code: `418d926`.
Plan: `docs/plans/phase-5-simulation-study.md`.

## The question
Synthetic students have a **known** true skill. Does the measurement layer (Bayesian mastery + adaptive question
choice) find out what they know faster and more reliably than fixed interviews? Does it still hold when the
engine's model of students is **wrong**? The worlds are:

- M0: the engine's model is right;
- M1a / M1b: wrong difficulty labels, at random / all one level too easy;
- M2a: hump-shaped score curves;
- M2b: skill is continuous, not mastered / not mastered;
- M3a / M3b: guess / slip 0.15 higher than assumed;
- M4a / M4b: resumes overclaim / underclaim;
- M6: M1a + M2a + M4a combined;
- M7: a per-session "good / bad day" effect, so answers within a session are correlated.

The policies compared:
- **adaptive**: the app's engine, imported, not copied;
- **fixed**: the Module 3 interview plan;
- **fixed-medium**: round-robin over the skills, always medium;
- **random**.

Each policy gets the same 5000 students per world.

## Pre-registered criteria
All six criteria are judged on 95 % bootstrap confidence intervals (2000 resamples, paired).
The comparator is the strongest non-adaptive policy in each case.

| # | Criterion | Result | Key number (95 % CI) |
|---|---|---|---|
| P1 | Efficiency: Brier ≥ 15 % lower than the strongest baseline at 10 questions (M0) | **PASS** | 31.3 % lower than fixed-medium [28.7, 34.0] (Brier 0.038 vs 0.055) |
| P2 | Robustness: never worse than the strongest baseline by > 0.005 Brier, in all 10 wrong-model worlds | **PASS** | worst: M2b +0.0027 [+0.0012, +0.0043]; M1b +0.0006 [−0.0019, +0.0029] (a tie with fixed) |
| P3 | Safety: false mastery ≤ 5 % and ≤ 2 points above the baseline at 20 questions, every world | **FAIL** (1 of 11 worlds) | M3a: 5.0 % [4.7, 5.3], +3.4 points over fixed [3.1, 3.7]. All other worlds pass; M7 is closest (2.5 %, +1.6 points) |
| P4 | Practice: true mastery gain, adaptive + hint/retry vs the best baseline (M0, M4a) | **FAIL** | L-flat: −1.8 points [−2.1, −1.6] (M0) and −2.4 (M4a). L-zone: +1.9 [+1.6, +2.1] and +2.2 (pass, but see below) |
| P5 | Shrinkage beats labels when labels are wrong (n = 20), costs ≤ 5 % when they are right | **FAIL** | M1b: −0.018 [−0.019, −0.016] (pass). M1a: +0.009 [+0.007, +0.011] (fail). M0: +59 % to +136 % (fail) |
| P6 | Discounting hinted retries is at least as good as counting them as unaided | **FAIL** (1 of 9 cells) | M0, lift 0.25: +0.0011 [−0.0002, +0.0025]. The other 8 cells pass |

P1's 15 % threshold and the choice of fixed-medium as the expected comparator were informed by the Phase 3
simulation, so **P1 is a confirmation, not a blind test**.

## What the results mean

### Assessment works (P1, P2)
This is the main claim. With 10 questions, adaptive selection cuts the error by about a third compared with the
best fixed order. It decides all 5 skills within 20 questions for 70 % of students (fixed-medium 62 %), with a
median of 10 questions against 14. It is also the best calibrated (ECE 0.006 vs 0.013).

It stays at least as good in every wrong-model world. The edge shrinks in two of them:
- **M1b** (every question harder than its label): adaptive only ties the fixed plan.
- **M2b** (continuous skill): adaptive is measurably worse than fixed-medium, by 0.003, which is within the margin.

![Brier vs questions](phase5/1-brier-vs-questions.svg)
![Robustness](phase5/2-robustness-brier-by-scenario.svg)

### False mastery: the stopping rule locks in lucky streaks (P3 failed)
Adaptive stops asking about a skill once P ≥ 95 %. A fixed interview keeps asking, so it can pull a lucky high
estimate back down. Adaptive's false mastery is therefore a little higher than the best baseline in every world except M2b
(+0.3 to +1.6 points), and higher still when the scorer is more lenient than the model assumes:
- **M3a** (guess 0.15 higher): 5.0 % of truly-not-mastered skills end up shown as mastered.
- **M7** (good-day sessions): 2.5 %.

What this means: false mastery depends on the guess rate being right. The guess rate is still a provisional
setting; the ~20 hand-labelled real answers that are pending would check it. Possible mitigations (not built):
- require a minimum number of answers before declaring mastery;
- keep asking one confirming question after a skill crosses 95 %.

![False mastery](phase5/3-false-mastery-by-scenario.svg)

### Practice: the hint + retry costs learning opportunities (P4 failed)
Under the flat learning model (a fixed chance to learn per question), adaptive practice with scaffolding gains
less true mastery than simply going through the fixed plan:
- 4.6 % vs 6.4 % of skills in M0;
- adaptive practice without retries: 5.5 %.

There are three reasons:
1. Retries use about 2.2 of the 10 question slots, and in this model a retry adds no extra learning.
2. Adaptive practice only targets the JD's required skills, including the one the resume already matched, while
   the fixed plan covers the gap skills that are rarely mastered. Gain is counted over all 5 skills.
3. "Study first" ends some sessions early: about 9.1 questions on average without retries.

The **L-zone pass is mostly built in.** In the two-state worlds only scaffolded questions can reach the 50–85 %
success zone, which was pre-registered as a caveat. Where the zone is meaningful (continuous skill, M2b, a
secondary scenario), scaffolding gains **less** than the fixed plan: 3.7 % vs 4.8 %.

What this means: the simulation does not support the claim that hint + retry makes practice teach more. Its
value rests entirely on an untested learning model. It may still help with motivation; this study cannot show
that.

![Practice](phase5/5-practice-mastery-gain.svg)

### Per-question difficulty: not worth switching on yet (P5 failed)
The pre-registered estimator was **biased**. To avoid leakage, it computed each student's P(mastered) without the
answer being scored. With only 3 other answers per student, those weights are noisy, and every item gets pulled
towards the average. A diagnostic during development confirmed this was the design, not a coding error.

With the correct labels (M0), the estimates are much worse than simply trusting the labels. Shrinkage beats the
labels only when they are systematically wrong (M1b).

An **exploratory** re-run (not pre-registered) used standard EM, which includes the answer:
- still worse than the labels under M0, by 0.014–0.019;
- better under M1a only at n = 50;
- clearly better under M1b at every n.

Downstream, the pre-registered shrinkage estimates used in the M1b assessment cut the Brier score from 0.091 to
0.063. This is the one place per-item calibration clearly pays off.

What this means: per-item calibration is worth it only to correct **systematic** label errors. The cheaper way
to spot those is the mean score per level (already on the admin page). Use per-item estimates only with ≥ 50
answers per item, which one user will not reach.

![Shrinkage](phase5/4-shrinkage-item-error.svg)

### Hint discount: insurance with a small premium (P6 failed in one cell)
Discounting hinted retries helps clearly in 6 of 9 cells:
- when the hint helps a lot (lift 0.6): −0.009 to −0.016 Brier;
- in the continuous-skill world, at every lift;
- with overclaiming resumes at lift 0.25.

When hints are useless (lift 0), the discount costs 0.002, within the 0.005 allowed. In the one failing cell (M0,
lift 0.25, the engine's own assumption) it is no better than counting the retry as unaided: +0.001, with a CI
that crosses 0. That is a tie, not a demonstrated gain.

What this means: keep the discount. It is insurance against hints helping more than assumed, at a small cost when
they don't.

![Hint discount](phase5/6-hint-discount.svg)

## Limitations
- **Every world is a model.** M2a, M2b and M7 are the main guards against circularity, but no world is a real
  student. These results show robustness to known kinds of error, not real-student validity.
- Study B depends on its learning model, and neither learning model is measured anywhere.
- The fixed baseline asks technical questions only: no project or HR questions, no follow-ups.
- Many comparisons: only P1–P6 are claims. Everything else, including the exploratory EM, is descriptive.
- Nothing in the engine was changed because of these results; any change is a separate decision.

## Deviations from the plan
- No changes to the criteria, N or seeds.
- Bootstrap seeds for criteria with two CIs per cell get a suffix (`-adaptive`, `-diff`), as listed in the
  results file's `implementationNotes`.
- Study D applies the retry thresholds without the 4-per-skill session cap, as Phase 4's `sim:scaffold` did.
- The exploratory standard-EM analysis was added after the development run and is reported separately.
