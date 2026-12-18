// Phase 7 (C3): how much ONE answer may move a mastery estimate, per kind of evidence (domain).
//
// In plain words: the AI (or the code) gives the evidence, these numbers decide how much to trust it.
// Each answer updates mastery with a tempered Bayes step, P ∝ P · L^w (bkt.js), where
//   w = reliability(domain) × the answer's own weight (scoring confidence, skipped, repeat, two-skill, hint …)
// and the change in the odds of "mastered" is then capped at × maxOddsFactor (and ÷ maxOddsFactor).
//   - aptitude: answers are checked exactly in code (right is right) -> full trust. Its binary likelihood moves
//     the odds by at most ×3.6 / ÷7.5 anyway, so no cap is needed.
//   - technical: scored by AI judges that can agree with each other and still be lenient (live test 2026-12-09:
//     98/100 for a 4-sentence answer moved JavaScript 9 % -> 74 %). Reliability chosen by `npm run
//     sim:reliability` under the model's own assumptions (see TECHNICAL_CHOICE below), not proven on real data.
//   - hr: Phase 9 eval of prompt hr1 (2026-12-18, eval/hr/results/hr-eval-2026-12-18-04-31.json) FAILED its pre-set
//     rule on criterion 8 (429/434 quotes verified, the rule needs 100 %; 7 of 8 criteria passed). Decision D5:
//     HR practice ships with feedback, but HR answers do NOT move mastery (reliability 0) and the HR round is shown
//     as "practice only, not counted in readiness" until a revised prompt passes a NEW pre-set run on a new answer
//     set. HR_PRACTICE_ONLY below is the switch the rest of the app reads.
// A cap is monotone: a higher score is still never weaker evidence; scores at the very top simply tie.

/** Result of `npm run sim:reliability` (eval/sim/results/reliability-*.json); see the rule in that script */
// sim:reliability 2026-12-15 (N 5000, eval/sim/results/reliability-2026-12-15.json): 1.0 + cap 6 and 0.8 without a cap
// tied on movement (0.12679) and the pre-set rule had no tie-break; 1.0 + cap 6 was chosen AFTER the simulation because the cap directly bounds one answer's effect (live case
// 9 % -> 37 %; reliability 0.8 alone -> 59 %). Brier@10 in M0 +0.0076 [0.0064, 0.0089] vs the Phase 5 engine;
// worst-world false "mastered" 1.11 % (M3a) vs 2.39 %. 0.6 and 0.5 failed the Brier margin (+0.024 / +0.040).
export const TECHNICAL_CHOICE = { reliability: 1.0, maxOddsFactor: 6, source: 'sim:reliability 2026-12-15' };

export const RELIABILITY = {
  aptitude: { reliability: 1.0, maxOddsFactor: Infinity },
  technical: { reliability: TECHNICAL_CHOICE.reliability, maxOddsFactor: TECHNICAL_CHOICE.maxOddsFactor },
  hr: { reliability: 0, maxOddsFactor: 3 }, // practice only (eval failed, D5); the cap stays the plan's placeholder
};

/** HR answers are scored and get feedback, but count for nothing in mastery and readiness (D5) */
export const HR_PRACTICE_ONLY = RELIABILITY.hr.reliability === 0;
export const HR_EVAL = { prompt: 'hr1', result: 'FAIL (criterion 8: quotes 429/434)', file: 'eval/hr/results/hr-eval-2026-12-18-04-31.json' };

export const DOMAINS = Object.keys(RELIABILITY);
export const reliabilityFor = (domain = 'technical') => RELIABILITY[domain] || RELIABILITY.technical;
