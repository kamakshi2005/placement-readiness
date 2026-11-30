# Phase 5 plan: simulation study

Status: **awaiting approval** (2026-11-30). Approving this plan also approves the defaults in section 10 and
**freezes the pre-registered metrics and success criteria in section 6**. They are committed before any study
run; the results report links to that commit and lists every deviation.

## 1. Question (in plain words)
Does the measurement layer pay off? With synthetic students whose **true** skill is known, compare:

- **adaptive**: the real Phase 3 engine (expected information gain × JD importance, caps, stopping);
- **fixed**: the Module 3 fixed interview (planned in advance: gaps first, difficulty from the match status);
- **random**: a random skill and level for every question.

The comparison also has to hold when the engine's model of students is **wrong**. Phase 3 showed that adaptive
selection trusts its model: under wrong labels it made slightly more wrong decisions. So model misspecification
is the core of this study, not an extra.

Four studies:
- **A**: assessment. How quickly and how correctly does each policy find out what the student knows?
- **B**: practice. Does adaptive practice with hint and retry produce more true mastery than fixed or random practice?
- **C**: per-question difficulty estimation (shrinkage). Can answer statistics correct wrong difficulty labels, and how many answers per item does that need?
- **D**: hint effect. Phase 4's discount for hinted answers is tested when the true hint effect differs from the assumed one.

What this study can and cannot show: it tests the engine's logic and how robust it is to known kinds of model
error. It **cannot** show that real students behave like any simulated world. Every scenario is still a model
of students, so the results are evidence of robustness, not proof.

## 2. Principles
- **The real engine code is tested, not a copy of it.** `selection.js`, `bkt.js` (`traceSkill`, `levelParams`,
  `hintedParams`), the retry rules (`retryEligible` logic) and the Phase 2 priors and weights are imported
  directly. Only the student, the item bank and the scorer are simulated.
- **No AI calls.** Scores come from the simulated world, so the study uses no API quota and can be repeated.
- **Paired comparisons (common random numbers).** Every student's answer to a given item is fixed in advance
  by a seed of (scenario, student, item, attempt). Policies therefore differ only in which questions they ask,
  never in luck.
- **Seeded and reproducible.** Seeds, N and all settings are written into the results file together with the
  git commit.

## 3. The simulated world
**Students.** Each student has 5 JD skills: 3 required and 2 nice-to-have. Each skill has a Module 2 match
status (missing / partial / matched, mixed as in real analyses) that sets the engine's prior. The **true**
state is drawn from a true base rate per status. In the correct world these base rates equal the priors
(0.15 / 0.35 / 0.60).

**Item bank.** For every skill and level there are 8 items. Each item has a **true item-specific** guess and
slip, drawn around its true level's values (±30 %, kept above the uniform-part floors). Items within a level
therefore really differ. Each item also has a **label** (the level the engine believes), which differs from
the true level in the label scenarios.

**Scores.** A score is drawn from the true score curve for (item, true state), plus scorer noise whose size
depends on a simulated scoring confidence (as in `sim:adaptive`: confidence 0.5–1, noise sd 3 + 20·(1 − confidence)).

**Learning** (study B only). After feedback on a skill, a not-mastered skill becomes mastered with a
probability that depends on the learning model (section 5B).

## 4. Scenarios (model misspecification is mandatory)
The engine always uses its own settings. Only the world changes.

| Id | World differs from the engine's model by… | Detail |
|---|---|---|
| **M0** | nothing (correct model) | reference |
| **M1a** | wrong difficulty labels, random | 30 % of items labelled one level off (random direction) |
| **M1b** | wrong difficulty labels, systematic | every item is truly one level harder than labelled |
| **M2a** | wrong score curves: hump-shaped | mastered scores centred ~75 (Beta(6,2)), not mastered ~30 (Beta(2,4.5)) instead of the one-sided curves |
| **M2b** | wrong score curves: **not binary** | continuous ability θ ~ N(μ_status, 1); P(score high) rises smoothly with θ − item difficulty; "mastered" = θ ≥ θ* (chosen so base rates match the priors). The engine still assumes two states. |
| **M3a** | wrong guess | true guess + 0.15 at every level (lenient scorer, or guessable questions) |
| **M3b** | wrong slip | true slip + 0.15 at every level (harsh scorer, or careless strong students) |
| **M4a** | wrong priors: resumes overclaim | true base rates 0.10 / 0.20 / 0.30 (missing / partial / matched) |
| **M4b** | wrong priors: resumes underclaim | true base rates 0.30 / 0.60 / 0.85 |
| **M5** | hint effect different from assumed | true hint lift 0 / 0.25 (as assumed) / 0.6 (study B and D only) |
| **M6** | combined worst plausible case | M1a + M2a + M4a together |

## 5. Studies and policies
**A: assessment (no learning).** Budgets of 5, 10, 15 and 20 questions. N = 5000 students per scenario.

| Policy | Rule |
|---|---|
| adaptive | `selectNext({ goal: 'assess' })` with the app's caps (4 per skill) and stopping at P ≥ 95 % |
| fixed | Module 3 plan: skills ordered missing-required → partial-required → missing-nice → partial-nice → matched, asked in turn. Difficulty from the status (missing easy; partial / matched medium). No adapting and no stopping. |
| fixed-medium | round-robin over skills, always medium (the Phase 3 baseline) |
| random | a random skill and a random level |

Every policy updates mastery with the same engine code, so they differ only in which question is asked.

**B: practice (with learning).** 10 practice questions on the target skills, N = 5000.

Policies:
- adaptive practice with hint and retry (the app);
- adaptive practice without scaffolding;
- fixed practice (the fixed plan, with feedback after each answer);
- random.

Learning models: both are run, and a claim needs both to agree.
- **L-flat**: after feedback, P(learn) = 0.05 whatever the difficulty.
- **L-zone**: P(learn) = 0.08 if the student's chance of success on that question was 50–85 %, 0.03 otherwise (the "desirable difficulty" idea).

**C: per-question difficulty (shrinkage).** A shared bank answered by a cohort, with n = 5, 10, 20 and 50
answers per item, under M0, M1a and M1b. For each item:
- **label-only**: today's app (the level's guess/slip);
- **raw**: guess and slip estimated from the item's answers. Each answer is weighted by the student's
  P(mastered) computed **without** that answer (EM-style responsibilities), to avoid leakage;
- **shrinkage**: (n_eff·raw + k·level value) / (n_eff + k), with k = 10 (sensitivity check with k = 5 and k = 20).

Measured: error of the item's predicted P(score ≥ 60 | mastered / not mastered) against the item's truth; and
the downstream effect when study A's adaptive policy uses the estimated item values instead of the labels.

**D: hint effect.** Phase 4's `sim:scaffold`, extended. Three ways to count hinted retries (discounted /
treated as unaided / ignored) under hint lift 0, 0.25 and 0.6, combined with M0, M2b and M4a, with
learning (L-flat).

## 6. Pre-registered metrics and success criteria (frozen on approval)
Definitions:
- **accuracy** = share of skills where (P ≥ 0.5) matches the true state;
- **Brier** = mean (P − truth)²;
- **decided** = P ≥ 0.95 or P ≤ 0.05;
- **wrong decision** = decided but opposite to the truth;
- **false mastery** = P ≥ 0.95 while truly not mastered;
- **range coverage** = share of skills whose middle-80 % range (the Phase 2 `masteryRange`) contains the
  truth's side.

All comparisons are **paired** (same students). 95 % confidence intervals use a bootstrap over students
(2000 resamples).

### Primary criteria
| # | Study | Criterion | Passes if |
|---|---|---|---|
| P1 | A | **Efficiency** in M0: Brier at budget 10, adaptive vs fixed | adaptive ≥ 15 % lower and the CI of the difference excludes 0 |
| P2 | A | **Robustness**: Brier at budget 10, adaptive vs fixed, in every misspecification scenario (M1a–M4b, M6) | non-inferior: upper CI bound of (adaptive − fixed) ≤ +0.005 |
| P3 | A | **Safety**: false mastery at budget 20, every scenario | adaptive ≤ 5 % and ≤ fixed + 2 percentage points |
| P4 | B | **Practice**: true mastery gain after 10 questions, adaptive + scaffolding vs fixed | non-inferior under L-flat (CI lower bound ≥ −1 pp) AND better under L-zone (CI excludes 0), in M0 and M4a |
| P5 | C | **Shrinkage**: item prediction error | shrinkage error < label-only error at n = 20 under M1a and M1b, AND shrinkage ≤ label-only + 5 % at every n under M0 |
| P6 | D | **Hint discount**: Brier, discounted vs treated as unaided | discounted ≤ unaided at lift 0.25 and 0.6; at lift 0, discounted costs ≤ 0.005 |

### Secondary (descriptive, no pass/fail)
- accuracy and Brier at every budget;
- decided share and wrong decisions;
- median questions until all 5 skills are decided;
- calibration (ECE, 10 bins);
- range coverage;
- questions per skill and per level;
- in study C, the smallest n at which shrinkage beats label-only. This is a recommendation for when the app should switch per-item calibration on (the Phase 3 plan said ≥ 10 answers).

### Rules
- A failed criterion is reported as failed. No settings are tuned on study results.
- Any exploratory re-run (for example with a changed setting) is labelled **exploratory** and kept apart from
  the pre-registered results.
- Seeds and N are fixed now: `phase5-<study>-<scenario>`, with the N values above. A `--quick` mode (N = 300)
  exists for development only, and its output is never reported.
- `eval/sim/preregistration.json` holds these criteria in machine-readable form. The runner checks the
  criteria automatically, and the report prints PASS / FAIL for each one.

## 7. Outputs
- `npm run sim:study`: runs A–D and writes `eval/sim/results/phase5-<date>.json` (all metrics with CIs, plus
  the settings, seeds and the pre-registration commit hash).
- **Charts** as SVG files with no new dependency (a small SVG helper; GitHub shows SVG in a README) in `docs/results/phase5/`:
  1. Brier vs number of questions, per policy (M0);
  2. Brier at budget 10 per scenario, adaptive vs fixed vs random, with CIs (the robustness chart);
  3. false mastery per scenario;
  4. shrinkage: item prediction error vs answers per item (label-only / raw / shrinkage);
  5. practice: true mastery gain per policy under L-flat and L-zone;
  6. hint discount: Brier for discounted / unaided / ignored per hint lift.
- **Write-up** `docs/results/phase5-simulation.md` (about one page): the question, the worlds, a criteria
  table with PASS / FAIL, the charts, and the limitations. A short README section links to it, with 2 charts
  and 3–4 sentences.

## 8. Build steps
1. `server/sim/` modules:
   - `world.js`: students, bank, true curves per scenario, answers with common random numbers;
   - `policies.js`: adaptive, fixed, fixed-medium and random, plus practice variants;
   - `estimators.js`: raw / EM and shrinkage;
   - `stats.js`: paired bootstrap CIs and ECE;
   - `svg.js`: line and bar charts.
2. Unit tests:
   - the world generates its scenarios correctly (e.g. M1a mislabels about 30 %, M4a base rates);
   - common random numbers (the same student and item give the same score under every policy);
   - the fixed policy matches the Module 3 planner's ordering;
   - the estimator recovers known guess/slip on a toy bank;
   - bootstrap CIs on a known case;
   - the SVG output is well-formed.
3. Commit the plan and `preregistration.json` **before** the first full run.
4. Full runs, then charts, then the write-up, then the README section. Phase-end report.

## 9. Cost and runtime
- **AI quota:** none.
- **Runtime:** estimated 10–30 minutes in total. The information-gain table is cached per level. If it runs
  longer, study A's N drops to 3000; this would be logged as a deviation before running.

## 10. Defaults (approved together with this plan unless changed)
1. 5 skills per student (3 required, 2 nice-to-have); 8 items per skill and level with item-specific
   guess/slip (±30 %).
2. N = 5000 students per scenario (A, B, D); a cohort of 2000 students for C; bootstrap 2000 resamples.
3. Budgets of 5 / 10 / 15 / 20 for A; 10 practice questions for B.
4. Thresholds as in section 6: P1 15 % Brier reduction; P2 non-inferiority margin 0.005; P3 5 % false mastery
   and ≤ +2 pp; P4 margin 1 pp; P5 margin 5 %; P6 margin 0.005.
5. Learning models L-flat 0.05 and L-zone 0.08 / 0.03 (50–85 % success zone).
6. Shrinkage k = 10 (sensitivity check with 5 and 20).
7. Charts as dependency-free SVG; write-up about one page.

## 11. Risks
- **Circularity.** Most worlds come from the same model family as the engine. M2a / M2b (different curve
  shapes and non-binary skill) are the main guard, but none of the worlds is a real student.
- **Study B depends on its learning model.** Learning is not measured anywhere in this project. That is why
  two models are run and a claim needs both to agree.
- **The fixed baseline is a simplification.** Only technical questions are simulated; no project or HR
  questions and no follow-ups, since follow-ups need an LLM.
- **Many comparisons.** Only P1–P6 are claims; everything else is descriptive.
- **Margins chosen in advance can turn out strict or loose.** They are still not changed after the results.

## 12. Out of scope for Phase 5
Real-student validation (needs usage data); simulating follow-up questions; changing engine settings based on
the results (that would be a later, separate decision); Phase 6 work (CI, job queue, deploy).
