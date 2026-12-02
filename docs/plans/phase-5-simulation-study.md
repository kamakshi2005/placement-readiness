# Phase 5 plan: simulation study

Status: **implemented 2026-12-02**: results in `docs/results/phase5-simulation.md` (P1, P2 pass; P3–P6 fail). Originally **approved 2026-12-02 with changes** (see "Changes at approval" below). The metrics, success criteria,
N and seeds in sections 4–6 are **frozen**: they are written to `server/eval/sim/preregistration.json` and
committed **before any simulation code is run** (not even a development run). The results report links to that
commit and lists every deviation.

### Changes at approval (2026-12-02, Kamakshi)
1. P1 compares adaptive with the **strongest non-adaptive baseline** (expected: all-medium round-robin), not with
   the fixed interview plan. All baselines are reported. P1 is measured at a budget of **10 questions** (the app's
   adaptive session limit).
2. **Every criterion is judged on 95 % bootstrap confidence intervals**, not point estimates. N per scenario and
   all seeds are pre-registered.
3. New mandatory misspecification scenario **M7: within-session correlated performance** (a per-session
   "good / bad day" effect), because independence within a session is a documented assumption.
4. The write-up notes that P1's threshold (15 %) was informed by the Phase 3 simulation, so it is not fully blind.
5. A failed criterion is reported as a failure with what it means, never dropped.

### Clarifications fixed before running (Claude, logged in the Decision log)
Points the approved plan left open, decided now, before any code exists:
- "Strongest baseline" rule, applied to every criterion (P1–P4), not only P1: the comparator is the non-adaptive
  policy with the **best point estimate** on that criterion's metric in that scenario. This is stricter for
  adaptive than a fixed comparator.
- Practice budget (study B) counts **retries as questions** (the app's rule: retries count towards the session
  limit). Learning happens once per main question, after its feedback (after the retry, when there is one).
- L-zone's "chance of success" = the student's true chance of finally succeeding on the question **including a
  hinted retry when the policy would offer one** (see section 5B, with the caveat that this favours scaffolding
  by construction in the two-state worlds).
- Exact definitions of M1b at the hard level, M2a and M2b (section 4), the shrinkage cohort (5C) and the
  truth used to score item estimates (5C).

## 1. Question (in plain words)
Does the measurement layer pay off? With synthetic students whose **true** skill is known, compare:

- **adaptive**: the real Phase 3 engine (expected information gain × JD importance, caps, stopping);
- **fixed**: the Module 3 fixed interview (planned in advance: gaps first, difficulty from the match status);
- **fixed-medium**: round-robin over the skills, always medium (the Phase 3 baseline);
- **random**: a random skill and level for every question.

The comparison also has to hold when the engine's model of students is **wrong**. Phase 3 showed that adaptive
selection trusts its model: under wrong labels it made slightly more wrong decisions. So model misspecification
is the core of this study, not an extra.

Four studies:
- **A**: assessment. How quickly and how correctly does each policy find out what the student knows?
- **B**: practice. Does adaptive practice with hint and retry produce more true mastery than fixed or random practice?
- **C**: per-question difficulty estimation (shrinkage). Can answer statistics correct wrong difficulty labels, and
  how many answers per item does that need?
- **D**: hint effect. Phase 4's discount for hinted answers, tested when the true hint effect differs from the assumed one.

What this study can and cannot show: it tests the engine's logic and how robust it is to known kinds of model
error. It **cannot** show that real students behave like any simulated world. Every scenario is still a model
of students, so the results are evidence of robustness, not proof.

## 2. Principles
- **The real engine code is tested, not a copy of it.** Imported directly: `selectNext`, `practiceLevel`,
  `needsStudyFirst` (`selection.js`); `bayesUpdate`, `likelihoods`, `levelParams`, `hintedParams`, `learnStep`,
  `masteryRange` (`bkt.js`); `retryEligible` (`adaptiveSession.js`); `pickTechnicalSkills` +
  `DIFFICULTY_BY_SOURCE` (the Module 3 planner); `PRIORS`, `WEIGHTS`, `MASTERED_AT`, `ADAPTIVE`, `RETRY`.
  Only the student, the item bank and the scorer are simulated.
- **No AI calls.** Scores come from the simulated world: no API quota, fully repeatable.
- **Paired comparisons (common random numbers).** The random numbers behind a student's answer are fixed by
  (scenario, student, skill, label level, item slot, attempt). Policies differ only in which questions they ask,
  never in luck.
- **Seeded and reproducible.** Seeds, N and all settings are written into the results file with the git commit.

## 3. The simulated world
**Students.** 5 JD skills: s0 required/missing, s1 required/partial, s2 required/matched, s3 nice/missing,
s4 nice/partial (the Phase 3 pattern). The engine's prior is the Phase 2 prior for the status
(0.15 / 0.35 / 0.60). The **true** state is drawn from a true base rate per status; in the correct world the base
rates equal the priors.

**Item bank** (one per scenario run, shared by all its students). For every skill and **label** level, 8 items.
Each item has a true level (= the label, except in M1) and **true item-specific** guess and slip: the true level's
values × U(0.7, 1.3) each, kept within guess 0.07–0.50 and slip 0.10–0.45 (the engine's floors and caps),
rounded to 0.01. A policy that asks (skill, level) gets the next unused item of that label (slots 0, 1, 2, …;
after 8 the slots repeat as new attempts).

**Scores** (two-state worlds): q drawn from the item's true score curve for the student's true state (the
engine's curve family: one-sided Beta fitted to the item's guess/slip + 15 % uniform part); scoring confidence
c = U(0.85, 1) with probability 0.85, else U(0.5, 0.85); score = round(clamp(100·q + N(0, 1)·(3 + 20·(1 − c)), 0, 100)).
The engine updates with weight = c (its expected scoring confidence), as in Phase 3.

**Learning** (studies B and D): see section 5B.

## 4. Scenarios (model misspecification is mandatory)
The engine always uses its own settings. Only the world changes.

| Id | World differs from the engine's model by… | Exact definition |
|---|---|---|
| **M0** | nothing (correct model; items still vary ±30 % within a level) | reference |
| **M1a** | wrong difficulty labels, random | each item's true level is one level off its label with probability 0.30 (direction random; forced inwards at easy/hard) |
| **M1b** | wrong difficulty labels, systematic | every item is truly one level harder: easy→medium, medium→hard, hard→"very hard" (guess 0.07, slip 0.40) |
| **M2a** | wrong score curves: hump-shaped | no uniform part; mastered Beta(a, 2), not mastered Beta(2, b) with a, b fitted to the item's guess/slip (medium: Beta(7.2, 2), mean 78 / Beta(2, 2.8), mean 41). Same guess/slip as the engine, different shape |
| **M2b** | skill is **not binary** | ability θ ~ N(μ_status, 1), "mastered" (the truth for all metrics) = θ ≥ 0, μ_status = Φ⁻¹(base rate). Item difficulty δ = −1 / 0 / +1 (easy / medium / hard) + U(−0.3, 0.3). q ~ Beta(10m, 10(1 − m)), m = logistic(1.7·(θ − δ + 0.3)), then scorer noise as above. The engine still assumes two states |
| **M3a** | wrong guess | true guess + 0.15 on every item (lenient scorer or guessable questions) |
| **M3b** | wrong slip | true slip + 0.15 on every item (harsh scorer or careless strong students) |
| **M4a** | wrong priors: resumes overclaim | true base rates 0.10 / 0.20 / 0.30 (missing / partial / matched) |
| **M4b** | wrong priors: resumes underclaim | true base rates 0.30 / 0.60 / 0.85 |
| **M5** | hint effect ≠ assumed | true hint lift 0 / 0.25 (≈ the engine's assumption) / 0.6: a not-mastered student answers the hinted retry as a mastered one with probability = lift (M2b: with θ raised to max(θ, 1)). Studies B and D |
| **M6** | combined worst plausible case | M1a + M2a + M4a |
| **M7** | **within-session correlated performance** | each student session gets a "day effect" d ~ N(0, 12) score points, added to every score of that session before clamping (otherwise M0). Answers in a session are then correlated, which the engine assumes away |

## 5. Studies and policies
### A: assessment (no learning)
Budgets 5, 10, 15, 20 questions (the budget is the session length; the app uses 10). **N = 5000 students per
scenario**, scenarios M0, M1a, M1b, M2a, M2b, M3a, M3b, M4a, M4b, M6, M7.

| Policy | Rule |
|---|---|
| adaptive | `selectNext({ goal: 'assess' })` (required ×2), app caps (4 per skill), skills at P ≥ 95 % are not asked; the session ends when nothing is eligible |
| fixed | Module 3 order from `pickTechnicalSkills(…, 5, 'gap')`: s0, s1, s3, s4, s2, repeated; difficulty from `DIFFICULTY_BY_SOURCE` (missing easy, partial/matched medium). No adapting, no stopping |
| fixed-medium | round-robin s0…s4, always medium |
| random | a random skill and a random level each question |

All policies update mastery with the same engine code (`bayesUpdate` + `likelihoods` + `levelParams` of the label).
Downstream check for C (secondary): "adaptive-est" = adaptive, but the mastery update uses per-item guess/slip
estimated by shrinkage (k = 10) from a separate cohort with n = 20 answers per item on the same bank (M0, M1a, M1b).
Selection still uses the labels (the information-gain table is per level).

### B: practice (with learning)
**10 questions per student, retries included. N = 5000.** Scenarios M0 and M4a (primary), M1a, M2b, M7
(secondary). Hint lift 0.25 (secondary: 0 and 0.6 in M0).

Policies:
- adaptive + scaffolding: `selectNext({ goal: 'practice' })` on the required skills not yet at 95 %, study-first
  stops (`needsStudyFirst`), a retry when `retryEligible` (P before < 50 %, score < 60, limits); the engine's belief
  adds the 0.05 learning step between same-skill questions after feedback, and reads the retry with
  `hintedParams` and weight × 0.5;
- adaptive without scaffolding (same, never a retry);
- fixed (Module 3 order and levels, feedback after each answer);
- fixed-medium; random.

True learning, once per main question after its feedback (both models are run; a claim needs both):
- **L-flat**: a not-mastered skill becomes mastered with P = 0.05.
- **L-zone**: P = 0.08 if the student's true chance of finally succeeding on that question (score ≥ 60 on the
  first attempt, or on the hinted retry when the policy would offer one after a failure) is 50–85 %, else 0.03.
  **Caveat, stated now:** in the two-state worlds a not-mastered student's unaided chance is the item's guess
  (≤ 0.46), so only scaffolded questions can reach the zone; L-zone therefore favours scaffolding **by
  construction** there. Only M2b (continuous ability) tests the zone idea properly.
- M2b: learning sets θ to max(θ, 0.5).

### C: per-question difficulty (shrinkage)
Scenarios M0, M1a, M1b; n = 5, 10, 20, 50 answers per item. A bank of 120 items (5 skills × 3 levels × 8) is
answered by 6n students, each answering 4 items per skill (items dealt from n shuffled copies of the 24 items of
the skill, so every item gets exactly n answers and no student repeats an item). The cohort of **2000 students** is
split into ⌊2000 / 6n⌋ such banks (66 / 33 / 16 / 6). Per item:
- **label-only**: today's app (the label level's guess/slip);
- **raw (EM)**: guess = Σ(1 − r)·[score ≥ 60] / Σ(1 − r), slip = Σ r·[score < 60] / Σ r, where r = the student's
  P(mastered) from the prior and their **other** answers on the skill (never the answer itself), using the current
  estimates for those other items; 5 iterations starting from the labels;
- **shrinkage**: (n_eff·raw + k·label) / (n_eff + k) per parameter (n_eff = Σ(1 − r) for guess, Σ r for slip),
  same EM; k = 10 (sensitivity 5 and 20).

**Error** per item = ½(|ĝ − g| + |ŝ − s|), against the item's true P(score ≥ 60 | not mastered) and
P(score < 60 | mastered) **including scorer noise** (computed numerically from the true curve and the noise).

### D: hint effect
Phase 4's `sim:scaffold`, extended with learning. One weak target skill per student (missing / partial
alternating), up to 6 main practice questions (each may get one retry), the app's rules, L-flat learning.
Three ways to count the hinted retry on the same answers: **discounted** (the app: `hintedParams`, weight × 0.5),
**unaided** (as an ordinary answer), **ignored**. Question choice follows the discounted P (the app). Worlds M0,
M2b, M4a × lift 0 / 0.25 / 0.6. **N = 5000** per cell. Outcome: Brier of the final P against the final true state.

## 6. Pre-registered metrics and success criteria (frozen)
Definitions (per student, at the given budget):
- **Brier** = mean over the student's 5 skills of (P − truth)²; reported as the mean over students;
- **accuracy** = share of skills where (P ≥ 0.5) matches the truth;
- **decided** = P ≥ 0.95 or P ≤ 0.05; **wrong decision** = decided but opposite to the truth;
- **false mastery** = (skills with P ≥ 0.95 that are truly not mastered) / (skills truly not mastered), pooled;
- **true mastery gain** (B) = mean over students of (truly mastered skills after − before) / 5, in percentage points;
- **range coverage** (secondary, first 1000 students, budget 10) = share of skills whose middle-80 % range
  (`masteryRange`) is on the truth's side (mastered: high ≥ 0.5; not mastered: low < 0.5);
- **ECE** (secondary) = 10 equal-width bins of P, weighted |mean P − observed rate|.

**Confidence intervals:** 95 % percentile bootstrap, **2000 resamples**, resampling students (C: items), paired
(the same resampled students for both policies). Bootstrap seed `phase5-boot-<criterion>-<scenario>`.
**A criterion passes only if its CI condition holds; point estimates never decide.**

**Comparator:** for each criterion and scenario, the non-adaptive policy (fixed, fixed-medium, random) with the best
point estimate on that metric (lowest Brier / lowest false mastery / highest gain). Expected: fixed-medium.

### Primary criteria
| # | Study | Criterion | Passes if (95 % CI) |
|---|---|---|---|
| P1 | A | **Efficiency**, M0, budget 10: relative Brier reduction 1 − Brier(adaptive) / Brier(comparator) | CI lower bound ≥ 0.15 |
| P2 | A | **Robustness**, budget 10, each of M1a, M1b, M2a, M2b, M3a, M3b, M4a, M4b, M6, M7: Brier(adaptive) − Brier(comparator) | CI upper bound ≤ +0.005 in **every** scenario |
| P3 | A | **Safety**, budget 20, M0 + the 10 scenarios above: false mastery | adaptive's CI upper bound ≤ 0.05 AND CI upper bound of (adaptive − comparator) ≤ +0.02, in **every** scenario |
| P4 | B | **Practice**, M0 and M4a, lift 0.25: true mastery gain, adaptive + scaffolding − comparator | L-flat: CI lower bound ≥ −1 pp; L-zone: CI lower bound > 0; in both scenarios |
| P5 | C | **Shrinkage** (k = 10): mean item error | M1a and M1b at n = 20: CI upper bound of (shrinkage − label-only) < 0; M0 at every n: CI upper bound of (shrinkage / label-only − 1) ≤ 0.05 |
| P6 | D | **Hint discount**: Brier(discounted) − Brier(unaided), in each of M0, M2b, M4a | lift 0.25 and 0.6: CI upper bound ≤ 0; lift 0: CI upper bound ≤ +0.005 |

Each sub-condition is reported separately; a criterion passes only if all its sub-conditions pass.

**Not fully blind:** P1's 15 % threshold and the expectation that fixed-medium is the strongest baseline were
informed by the Phase 3 simulation (Brier 0.031 vs 0.049 at 10 questions, a ~37 % reduction, in a similar
world). P1 is therefore a confirmation of that result in the new world, not a blind test.

### Secondary (descriptive, no pass/fail)
- accuracy and Brier at every budget, every policy; Brier against every baseline (not only the comparator);
- decided share and wrong decisions; median questions until all 5 skills are decided;
- calibration (ECE); range coverage; questions per skill and per level;
- importance-weighted Brier (required ×2), since the engine optimises it while the primary Brier weights all skills equally;
- B: practice success rate, gain under lift 0 / 0.6, secondary scenarios; adaptive without scaffolding;
- C: raw estimator, k = 5 / 20, the smallest n at which shrinkage beats label-only (a recommendation for when
  the app should switch per-item calibration on), and the adaptive-est downstream check;
- D: the "ignored" handling, accuracy and false mastery.

### Rules
- A failed criterion is reported as **FAIL** in the write-up, with what it means. Nothing is dropped.
- No setting is tuned on study results. An exploratory re-run is labelled **exploratory** and kept apart.
- `--quick` (N = 300) exists for development only; its output is never reported.
- Seeds: `phase5-<study>-<scenario>[-<variant>]` (e.g. `phase5-A-M0`, `phase5-B-M4a-lift0.25`, `phase5-C-M1a-n20`,
  `phase5-D-M2b-lift0.6`); bootstrap as above.
- `server/eval/sim/preregistration.json` holds all of this in machine-readable form; the runner reads it and prints
  PASS / FAIL per criterion and sub-condition.

## 7. Outputs
- `npm run sim:study`: runs A–D and writes `server/eval/sim/results/phase5-<date>.json` (all metrics with CIs,
  settings, seeds, the pre-registration commit).
- **Charts** as dependency-free SVG in `docs/results/phase5/`:
  1. Brier vs number of questions per policy (M0);
  2. Brier at budget 10 per scenario, adaptive vs baselines, with CIs (robustness);
  3. false mastery per scenario (budget 20);
  4. shrinkage: item error vs answers per item;
  5. practice: true mastery gain per policy under L-flat and L-zone;
  6. hint discount: Brier for discounted / unaided / ignored per lift.
- **Write-up** `docs/results/phase5-simulation.md`: question, worlds, PASS / FAIL table, charts, limitations.
  A short README section links to it, with 2 charts and 3–4 sentences.

## 8. Build steps
1. Commit this plan + `preregistration.json` (no simulation code exists yet).
2. `server/sim/`: `world.js`, `policies.js`, `estimators.js`, `stats.js`, `svg.js`, `runStudy.js`.
3. Unit tests: scenarios generated correctly (M1a ≈ 30 % mislabelled, M4a base rates, M7 correlation), common
   random numbers, fixed order = the Module 3 planner, incremental update = `traceSkill`, estimator recovers known
   guess/slip on a toy bank, bootstrap CI on a known case, SVG well-formed.
4. Full runs, charts, write-up, README section, phase-end report.

## 9. Cost and runtime
No AI quota. Estimated 10–30 minutes. If it runs much longer, N is **not** lowered silently: any change is logged
as a deviation before the full run.

## 10. Defaults (approved)
5 skills (3 required, 2 nice); 8 items per skill and level, item-specific guess/slip ±30 %; N = 5000 (A, B, D),
cohort 2000 (C), 2000 bootstrap resamples; budgets 5/10/15/20 (A), 10 (B); margins P1 15 %, P2 0.005, P3 5 % and
+2 pp, P4 1 pp, P5 5 %, P6 0.005; L-flat 0.05, L-zone 0.08/0.03 (50–85 %); k = 10 (5, 20); SVG charts.

## 11. Risks
- **Circularity.** Most worlds come from the engine's model family; M2a / M2b / M7 are the main guards. No world is
  a real student.
- **Study B depends on its learning model**, and L-zone favours scaffolding by construction in two-state worlds.
- **The fixed baseline is a simplification**: technical questions only, no project/HR questions, no follow-ups.
- **Many comparisons.** Only P1–P6 are claims.
- **Margins chosen in advance can turn out strict or loose.** They are not changed after the results.

## 12. Out of scope
Real-student validation; simulating follow-ups; changing engine settings from these results (a later, separate
decision); Phase 6 work.
