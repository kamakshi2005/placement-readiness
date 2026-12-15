// Phase 3 — choosing the next question. Pure maths (no AI, no database), unit-tested.
//
// Expected information gain (EIG) of asking a question of level L about a skill with P(mastered) = p:
//   EIG = H(p) − Σ_s  P(score in band s) · H(p after seeing s)
// H = binary entropy in bits (1 bit = complete uncertainty at p = 0.5, 0 bits = certain).
// The score is split into 50 bands; each band's probability comes from the predicted score
// distribution p·mastered-curve + (1 − p)·not-mastered-curve for that level. The update uses the
// same tempered Bayes rule as the mastery model, with the expected scoring confidence as weight.
import { curvesFor, levelParams, bayesUpdate } from '../mastery/bkt.js';
import { curveDensity } from '../../utils/beta.js';
import { CURVES, MASTERED_AT, CONFIRM } from '../../config/mastery.js';
import { ADAPTIVE, LEVELS } from '../../config/adaptive.js';
import { reliabilityFor } from '../../config/reliability.js';

const TECH = reliabilityFor('technical');

const BANDS = 50;

export function entropy(p) {
  if (p <= 0 || p >= 1) return 0;
  return -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p));
}

const tableCache = new Map();
/** Per level: for each score band, the likelihoods [L_mastered, L_notMastered] and band masses */
function likelihoodTable(level) {
  if (!tableCache.has(level)) {
    const params = levelParams(level);
    const c = curvesFor(params);
    const rows = [];
    for (let k = 0; k < BANDS; k++) {
      // band midpoint, clamped like real scores are
      const s = Math.min(CURVES.clamp[1], Math.max(CURVES.clamp[0], (k + 0.5) / BANDS));
      rows.push([curveDensity(s, c.mastered), curveDensity(s, c.notMastered)]);
    }
    const sumM = rows.reduce((t, r) => t + r[0], 0);
    const sumN = rows.reduce((t, r) => t + r[1], 0);
    tableCache.set(level, { rows, massM: rows.map((r) => r[0] / sumM), massN: rows.map((r) => r[1] / sumN), params });
  }
  return tableCache.get(level);
}

/** Expected information gain (bits) about a skill's mastery from one question of this level */
export function expectedInfoGain(p, level, weight = ADAPTIVE.expectedConfidence * TECH.reliability, cap = TECH.maxOddsFactor) {
  // (the table cache is per level; weight/cap only enter the posterior step below)
  const t = likelihoodTable(level);
  let expectedPosteriorH = 0;
  for (let k = 0; k < BANDS; k++) {
    const prob = p * t.massM[k] + (1 - p) * t.massN[k];
    if (prob > 0) expectedPosteriorH += prob * entropy(bayesUpdate(p, t.rows[k], weight, cap));
  }
  return Math.max(0, entropy(p) - expectedPosteriorH);
}

/** Predicted P(score ≥ 60) on a question of this level: P·(1 − slip) + (1 − P)·guess */
export function predictedSuccess(p, level) {
  const { guess, slip } = levelParams(level);
  return p * (1 - slip) + (1 - p) * guess;
}

/** Practice: the level whose predicted success is closest to the target (~70 %) */
export function practiceLevel(p, levels = LEVELS) {
  return levels.reduce((best, l) =>
    Math.abs(predictedSuccess(p, l) - ADAPTIVE.practiceTargetSuccess) < Math.abs(predictedSuccess(p, best) - ADAPTIVE.practiceTargetSuccess) ? l : best
  );
}

/** "Study first": ≥ 3 answers on the skill this session and still P < 40 % */
export function needsStudyFirst(answersThisSession, p) {
  return answersThisSession >= ADAPTIVE.studyNudge.afterAnswers && p < ADAPTIVE.studyNudge.below;
}

const pct = (x) => `${Math.round(x * 100)} %`;
const aLevel = (level) => (level === 'easy' ? 'an easy' : `a ${level}`);

/**
 * Pick the next (skill, level).
 * @param goal    'practice' | 'assess'
 * @param skills  [{ skill, name, importance, p, askedThisSession, stopped, confirmed }]
 *                 confirmed = declared mastered by the confirmation rule (decision.js); when it is not given,
 *                 P ≥ 95 % counts as confirmed (the behaviour before the rule)
 * @param lastSkill  canonical skill of the previous question (practice interleaving)
 * @param confirmInAssessment  false (default, decoupled): an assessment treats P ≥ 95 % as done and leaves the
 *                 confirming question to the next practice session; true: the 2026-12-02 rule (sim:confirm)
 * @returns { skill, name, level, p, infoGain, predictedSuccess, reason } or null (nothing left to ask)
 */
/**
 * @param update  how one answer moves mastery ({ reliability, maxOddsFactor }); default = the app's technical
 *                setting (config/reliability.js). The simulations pass their own (Phase 5: { 1, Infinity }).
 */
export function selectNext(args) {
  const update = args.update || TECH;
  const pick = choose({ ...args, update });
  return pick && { ...pick, update, ...explainPick({ ...pick, update }, pick.level) };
}

function choose({ goal, skills, lastSkill, confirmInAssessment = CONFIRM.inAssessment, update }) {
  const infoGain = (p, level) => expectedInfoGain(p, level, ADAPTIVE.expectedConfidence * update.reliability, update.maxOddsFactor);
  const isConfirmed = (s) => s.confirmed ?? s.p >= MASTERED_AT;
  // decoupled: measuring stops at 95 % in an assessment; only practice asks confirming questions
  const done = (s) => isConfirmed(s) || (goal === 'assess' && !confirmInAssessment && s.p >= MASTERED_AT);
  let eligible = skills.filter((s) => !done(s) && !s.stopped && (s.askedThisSession || 0) < ADAPTIVE.maxPerSkill);
  if (!eligible.length) return null;

  // Practice interleaves skills: never the same skill twice in a row while others remain, so the
  // next question is not short-term recall of key points just shown
  if (goal === 'practice' && eligible.length > 1) eligible = eligible.filter((s) => s.skill !== lastSkill);

  const weightOf = (s) => ADAPTIVE.importance[s.importance] ?? 1;

  // Confirmation rule: a skill above 95 % that is not yet confirmed gets ONE confirming question first (hard,
  // the level where a good score is the strongest evidence), most important skill first, then the highest P.
  // Decoupled (default): only in practice, i.e. at the start of the next practice session on that skill.
  const toConfirm = eligible.filter((s) => s.p >= MASTERED_AT).sort((a, b) => weightOf(b) - weightOf(a) || b.p - a.p);
  if (toConfirm.length) {
    const s = toConfirm[0];
    const level = CONFIRM.level;
    return {
      skill: s.skill,
      name: s.name,
      level,
      p: s.p,
      confirming: true,
      goal,
      importance: s.importance,
      infoGain: infoGain(s.p, level),
      predictedSuccess: predictedSuccess(s.p, level),
    };
  }

  if (goal === 'practice') {
    // weakest first, required before nice-to-have
    const s = [...eligible].sort((a, b) => weightOf(b) - weightOf(a) || a.p - b.p)[0];
    const level = practiceLevel(s.p);
    const ps = predictedSuccess(s.p, level);
    return {
      skill: s.skill,
      name: s.name,
      level,
      p: s.p,
      infoGain: infoGain(s.p, level),
      predictedSuccess: ps,
      goal,
      importance: s.importance,
      afterOtherSkill: !!lastSkill && lastSkill !== s.skill,
    };
  }

  // assessment: maximise importance × expected information gain over skills and levels
  let best = null;
  for (const s of eligible) {
    for (const level of LEVELS) {
      const eig = infoGain(s.p, level);
      const value = weightOf(s) * eig;
      if (!best || value > best.value) best = { s, level, eig, value };
    }
  }
  const { s, level, eig } = best;
  return {
    skill: s.skill,
    name: s.name,
    level,
    p: s.p,
    infoGain: eig,
    predictedSuccess: predictedSuccess(s.p, level),
    goal,
    importance: s.importance,
  };
}

const cap = (t) => t[0].toUpperCase() + t.slice(1);

/**
 * "Why this question?" (Phase 7, B3): 1–2 short sentences about the question ACTUALLY used, plus details.
 * Before, the text was written for the intended level and a note was appended when the bank had no unused
 * question at that level ("easy … 40 %" next to a medium question). Now it is rewritten for `level`.
 * @param pick   selectNext's pick ({ name, p, level (intended), goal, importance, confirming, afterOtherSkill })
 * @param level  the level of the question actually used
 * @returns { reason, details, predictedSuccess, infoGain } for that level
 */
export function explainPick(pick, level = pick.level) {
  const ps = predictedSuccess(pick.p, level);
  const u = pick.update || TECH;
  const eig = expectedInfoGain(pick.p, level, ADAPTIVE.expectedConfidence * u.reliability, u.maxOddsFactor);
  const fallback = level !== pick.level ? ` (no unused ${pick.level} question was left)` : '';
  const required = pick.importance === 'required';
  let reason;
  let details;
  if (pick.confirming) {
    reason = `${pick.name} looks mastered (estimated ${pct(pick.p)}). One ${level} question${fallback} checks it was not a lucky streak.`;
    details = 'A skill counts as mastered only after a confirming question keeps the estimate at 95 % or more.';
  } else if (pick.goal === 'practice') {
    reason = `${pick.name} is your weakest ${required ? 'required ' : ''}skill right now (estimated ${pct(pick.p)}). ${cap(aLevel(level))} question${fallback} gives you about a ${pct(ps)} chance of a good score.`;
    // only mention the ~70 % learning sweet spot when this question actually gets near it
    details =
      Math.abs(ps - ADAPTIVE.practiceTargetSuccess) <= 0.1
        ? 'That is close to the ~70 % that is best for learning.'
        : ps < ADAPTIVE.practiceTargetSuccess
          ? 'Expect it to be challenging; the feedback afterwards shows what a full answer covers.'
          : 'It stretches a skill you are close to mastering.';
    if (pick.afterOtherSkill) details += ' Skills take turns, so you are not asked the skill you just answered.';
  } else {
    reason = `${pick.name} (estimated ${pct(pick.p)}${required ? ', required by the job' : ''}): ${aLevel(level)} question${fallback} tells us the most about it right now.`;
    details = `Expected information: ${eig.toFixed(2)} bits. No feedback until the end of the assessment.`;
  }
  return { reason, details, predictedSuccess: ps, infoGain: eig };
}
