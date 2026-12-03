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

**Decision (2026-12-02):** hint + retry stays, as an **optional offer** (the student can decline it), offered for
motivation; our simulation did not show a learning benefit. Retries keep counting towards the session limit.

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

**Decision (2026-12-02):** per-question calibration stays **off**. The admin page's mean score per level is the
check for systematically wrong labels. Turning it on is worth it when there is **systematic label drift**, for
example:
- the mean scores per level stop being ordered easy > medium > hard;
- one level's mean score moves well away from what its guess/slip predict (for the same students);
- the items have enough answers (≥ 50 each) to estimate them individually.

In this simulation, correcting a systematic one-level shift cut the assessment error from 0.091 to 0.063.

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

## Exploratory, post hoc: the confirmation rule (not pre-registered)
Added after the results above, by decision on 2026-12-02. **It does not change the Phase 5 verdict.**

The new rule: a skill is declared mastered only if
- it is above 95 %;
- it has at least 2 unaided answers;
- one confirming question (hard), asked after it crossed 95 %, kept it there.

Study A was re-run with the same students, answers and seeds (`npm run sim:confirm`,
`server/eval/sim/results/phase5-confirm-2026-12-02.json`). False mastery below counts skills **declared**
mastered by the rule. All policies are judged by the same rule, so a fixed interview also "confirms" whenever it
happens to ask again above 95 %.

| World | False mastery at 20 q, before → with rule | vs best baseline | Brier at 10 q, before → with rule | vs best baseline |
|---|---|---|---|---|
| M0 | 0.7 % → **0.14 %** | +0.06 pts [−0.01, +0.12] | 0.038 → 0.043 | −0.012 [−0.013, −0.010] |
| M3a (lenient scorer) | 5.0 % → **1.9 %** [1.7, 2.1] | +1.1 pts [0.9, 1.4] | 0.084 → 0.087 | −0.013 |
| M7 (good/bad days) | 2.5 % → **1.1 %** | +0.6 pts | 0.077 → 0.078 | −0.012 |
| M1b (labels too easy) | 0.3 % → 0.09 % | +0.09 pts | 0.091 → 0.095 | **+0.0044 [+0.0021, +0.0067]** |
| M2b (continuous skill) | 0.09 % → 0.01 % | −0.08 pts | 0.077 → 0.080 | **+0.0053 [+0.0037, +0.0069]** |
| M4b (resumes underclaim) | 0.7 % → 0.13 % | +0.10 pts | 0.058 → 0.074 | −0.0016 [−0.0037, +0.0005] (tie) |

The other worlds (M1a, M2a, M3b, M4a, M6) are like M0: false mastery ≤ 0.34 %, and still clearly better than the
baselines.

What it means:
- **The rule does what it was for.** False mastery falls in every world. In the lenient-scorer world it is now
  1.9 %, within both of P3's limits (≤ 5 %, ≤ 2 points above the baseline). P3's original FAIL stands; this is a
  post-hoc observation.
- **It costs measurement efficiency.** Confirming questions are spent on skills that already look mastered, so
  Brier at 10 questions rises in every world:
  - in M0, adaptive's lead over fixed-medium shrinks from 31 % to 21 %;
  - with underclaiming resumes (M4b, many skills start high) the lead disappears;
  - in two wrong worlds (M1b, M2b) adaptive is now worse than the best baseline by more than P2's 0.005
    margin (upper CI bounds 0.0067 and 0.0069).
- So the rule trades some robustness of the **estimate** for safer **declarations**. For a tool that tells
  students "you have mastered this", that is the right side to err on. It should be re-checked once real data
  shows how lenient the scorer actually is.

## Exploratory, post hoc: decoupling the confirmation from the assessment (not pre-registered)
Added on 2026-12-03, before accepting the efficiency cost of the rule above. **It does not change the Phase 5
verdict.**

The idea: measuring and labelling are separate jobs.
- An assessment keeps the **original stopping rule**: it stops asking about a skill at P ≥ 95 % and shows it as
  "likely mastered, not yet confirmed".
- The confirming (hard) question is asked at the **start of the next practice session** on that skill.
- Only skills the confirmation rule accepts are shown as "mastered".

Study A was re-run with the same students, answers and seeds (`npm run sim:decoupled`,
`server/eval/sim/results/phase5-decoupled-2026-12-03.json`, N = 5000, 2000 bootstrap resamples).
- **Decoupled** is simulated as follows: at each budget, one hard confirming question is asked for every
  unconfirmed skill at ≥ 95 %, then the rule decides.
- The baselines get the same follow-up question, so "mastered" means the same thing for every policy.
- Nothing is learned or forgotten between the sessions (the study A world).

| World | False "mastered" at 20 q: original | current rule | **decoupled** [95 % CI] | decoupled − best baseline [upper] | Brier at 10 q: current → decoupled | decoupled − best baseline [upper] | accuracy at 10 q: current → decoupled |
|---|---|---|---|---|---|---|---|
| M0 | 0.68 % | 0.14 % | **0.14 %** [0.09, 0.20] | +0.05 [+0.11] | 0.043 → **0.038** | −0.0171 [−0.0156] | 94.8 → 95.5 % |
| M1a | 1.01 % | 0.34 % | **0.36 %** [0.27, 0.45] | +0.31 [+0.40] | 0.050 → **0.045** | −0.0182 [−0.0165] | 93.9 → 94.6 % |
| M1b | 0.32 % | 0.09 % | **0.09 %** [0.05, 0.14] | +0.09 [+0.13] | 0.095 → **0.091** | +0.0006 [+0.0028] | 88.4 → 88.8 % |
| M2a | 0.30 % | 0.08 % | **0.09 %** [0.05, 0.14] | +0.08 [+0.13] | 0.058 → **0.055** | −0.0186 [−0.0171] | 92.5 → 93.1 % |
| M2b | 0.09 % | 0.01 % | **0.01 %** [0.00, 0.02] | −0.08 [−0.03] | 0.080 → **0.077** | +0.0027 [+0.0043] | 89.6 → 89.9 % |
| M3a (lenient scorer) | 5.00 % | 1.92 % | **2.39 %** [2.17, 2.62] | +1.13 [+1.39] | 0.086 → **0.084** | −0.0150 [−0.0127] | 89.3 → 89.7 % |
| M3b | 0.55 % | 0.11 % | **0.13 %** [0.08, 0.19] | +0.04 [+0.11] | 0.099 → **0.096** | −0.0120 [−0.0100] | 87.9 → 88.3 % |
| M4a | 0.79 % | 0.18 % | **0.19 %** [0.14, 0.26] | +0.08 [+0.16] | 0.032 → **0.030** | −0.0180 [−0.0165] | 96.3 → 96.5 % |
| M4b (resumes underclaim) | 0.68 % | 0.13 % | **0.14 %** [0.08, 0.21] | +0.10 [+0.18] | 0.074 → **0.058** | −0.0178 [−0.0159] | 90.7 → 92.9 % |
| M6 | 0.57 % | 0.24 % | **0.28 %** [0.21, 0.36] | +0.25 [+0.33] | 0.051 → **0.050** | −0.0174 [−0.0159] | 93.5 → 93.7 % |
| M7 (good/bad days) | 2.48 % | 1.06 % | **1.27 %** [1.10, 1.45] | +0.50 [+0.67] | 0.078 → **0.077** | −0.0127 [−0.0108] | 90.4 → 90.6 % |

"Original" = P ≥ 95 % with no rule (the pre-registered definition). Accuracy and Brier of "decoupled" equal the
original adaptive engine (the assessment is unchanged). At 10 questions the picture is the same (all worlds
within the P3 limits).

What it means:
- **False "mastered" labels stay within P3's limits in every world**, at 10 and at 20 questions (≤ 5 %, and the
  upper CI bound of the difference to the best baseline ≤ 2 points; worst M3a: 2.39 % [2.17, 2.62], +1.13 points
  [upper 1.39]).
- **Less efficiency loss.** Brier at 10 questions is better than with the current rule in every world (paired
  differences 0.001–0.016, all CIs exclude 0), and the two worlds where the current rule broke P2's 0.005 margin
  are back inside it (M1b upper bound 0.0028, M2b 0.0043).
- **The price:** slightly more false "mastered" labels than the current rule (+0.0–0.5 points; M3a 1.92 → 2.39 %),
  because the confirming question no longer comes right after the streak but once at the next practice session.
- **Decision (by the rule set in advance):** both conditions hold, so the app switched to the decoupled version
  (2026-12-03, `CONFIRM.inAssessment = false`).
- **Caveat:**
  - the simulation asks every confirming question; in reality a student may never start the next practice
    session, and the skill then simply stays "likely mastered" (the safe direction);
  - learning or forgetting between sessions is not modelled.

## Limitations
- **Every world is a model.** M2a, M2b and M7 are the main guards against circularity, but no world is a real
  student. These results show robustness to known kinds of error, not real-student validity.
- Study B depends on its learning model, and neither learning model is measured anywhere.
- The fixed baseline asks technical questions only: no project or HR questions, no follow-ups.
- Many comparisons: only P1–P6 are claims. Everything else, including the exploratory EM, the confirmation
  rule and its decoupled variant, is descriptive.
- The pre-registered results above were produced before any engine change. The confirmation rule (next section)
  was added afterwards and is reported only as an exploratory analysis.
- Practice hints were rewritten on 2026-12-02 without metaphors; some are now too abstract (e.g. "Consider the
  operational state of a template when it is actively executed"). Review them with real use.

## Deviations from the plan
- No changes to the criteria, N or seeds.
- Bootstrap seeds for criteria with two CIs per cell get a suffix (`-adaptive`, `-diff`), as listed in the
  results file's `implementationNotes`.
- Study D applies the retry thresholds without the 4-per-skill session cap, as Phase 4's `sim:scaffold` did.
- The exploratory standard-EM analysis was added after the development run and is reported separately.
