// Phase 5, study C: per-item difficulty estimation from answer statistics.
//   label-only — the label level's guess/slip (today's app)
//   raw (EM)   — guess = Σ(1 − r)·[score ≥ 60] / Σ(1 − r), slip = Σ r·[score < 60] / Σ r
//   shrinkage  — (n_eff·raw + k·label) / (n_eff + k)  =  (Σ… + k·label) / (n_eff + k)
// r = the student's P(mastered) from the prior and their OTHER answers on the skill (never the answer itself),
// computed with the current estimates for those other items; 5 EM iterations starting from the labels.
// EXPLORATORY (not pre-registered, added after the development run showed the leave-one-out estimates are
// biased): responsibility = 'full' uses the student's posterior from ALL their answers, as in standard EM.
import { bayesUpdate, likelihoods, levelParams } from '../src/services/mastery/bkt.js';
import { LEVELS } from '../src/config/adaptive.js';
import { PRIORS } from '../src/config/mastery.js';
import { SKILLS, makeBank, makeStudent, answer, trueRates } from './world.js';
import { rng, shuffle } from './random.js';

const round2 = (x) => Math.round(x * 100) / 100;
/** Estimates as engine parameters: within the engine's floors/caps, rounded (curve cache) */
export const usable = ({ guess, slip }) => ({ guess: round2(Math.min(0.5, Math.max(0.07, guess))), slip: round2(Math.min(0.45, Math.max(0.1, slip))) });

/**
 * @param items    [{ id, label }]
 * @param answers  [{ student, skill, itemId, score, confidence }]
 * @param prior    (student, skill) -> prior P(mastered)
 * @param mode     'raw' | 'shrink'
 * @returns Map itemId -> { guess, slip, nGuess, nSlip }
 */
export function estimateItems({ items, answers, prior, mode, k = 10, iterations = 5, responsibility = 'leave-one-out' }) {
  const label = new Map(items.map((it) => [it.id, levelParams(it.label)]));
  let est = new Map(items.map((it) => [it.id, { ...label.get(it.id) }]));
  const groups = new Map(); // student|skill -> answer indices
  answers.forEach((a, idx) => {
    const key = `${a.student}|${a.skill}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(idx);
  });
  for (let it = 0; it < iterations; it++) {
    const sums = new Map(items.map((x) => [x.id, { gNum: 0, gDen: 0, sNum: 0, sDen: 0 }]));
    for (const [key, idxs] of groups) {
      const [student, skill] = key.split('|');
      const p0 = prior(student, Number(skill));
      let full = p0;
      if (responsibility === 'full') for (const o of idxs) full = bayesUpdate(full, likelihoods(answers[o].score, usable(est.get(answers[o].itemId))), answers[o].confidence);
      for (const j of idxs) {
        let r = responsibility === 'full' ? full : p0;
        if (responsibility !== 'full') for (const o of idxs) if (o !== j) r = bayesUpdate(r, likelihoods(answers[o].score, usable(est.get(answers[o].itemId))), answers[o].confidence);
        const a = answers[j];
        const s = sums.get(a.itemId);
        s.gDen += 1 - r;
        s.sDen += r;
        if (a.score >= 60) s.gNum += 1 - r;
        else s.sNum += r;
      }
    }
    est = new Map(
      items.map((x) => {
        const s = sums.get(x.id);
        const l = label.get(x.id);
        if (mode === 'raw') {
          return [x.id, { guess: s.gDen > 0 ? s.gNum / s.gDen : l.guess, slip: s.sDen > 0 ? s.sNum / s.sDen : l.slip, nGuess: s.gDen, nSlip: s.sDen }];
        }
        return [x.id, { guess: (s.gNum + k * l.guess) / (s.gDen + k), slip: (s.sNum + k * l.slip) / (s.sDen + k), nGuess: s.gDen, nSlip: s.sDen }];
      })
    );
  }
  return est;
}

/**
 * One cohort answering a bank: `students` students, each answering 4 items per skill, every item exactly n times
 * (items dealt from n shuffled copies of the skill's 24 items; 24 is a multiple of 4, so nobody repeats an item).
 */
export function cohortAnswers({ sc, seed, bank, n, perStudent = 4 }) {
  const r = rng(`${seed}|deal`);
  const perSkillItems = SKILLS.map((_, k) => LEVELS.flatMap((l) => bank[k][l]));
  const nStudents = (perSkillItems[0].length * n) / perStudent;
  const students = Array.from({ length: nStudents }, (_, s) => makeStudent(sc, seed, `c${s}`));
  const answers = [];
  SKILLS.forEach((_, k) => {
    const deck = [];
    for (let c = 0; c < n; c++) deck.push(...shuffle(perSkillItems[k], r));
    for (let s = 0; s < nStudents; s++) {
      for (const item of deck.slice(s * perStudent, (s + 1) * perStudent)) {
        const a = answer(sc, seed, students[s], k, item, 0);
        answers.push({ student: String(s), skill: k, itemId: item.id, score: a.score, confidence: a.confidence });
      }
    }
  });
  return { answers, prior: (student, k) => PRIORS[SKILLS[k].status], nStudents };
}

const err = (e, t) => (Math.abs(e.guess - t.guess) + Math.abs(e.slip - t.slip)) / 2;

/**
 * Study C for one (scenario, n): ⌊cohort / 6n⌋ banks, each answered by 6n students.
 * @returns per-item errors for every estimator (arrays aligned by item)
 */
export function runShrinkage({ sc, seed, n, cohort, ks, responsibility = 'leave-one-out' }) {
  const nBanks = Math.max(1, Math.floor(cohort / (6 * n)));
  const errors = { label: [], raw: [], ...Object.fromEntries(ks.map((k) => [`shrink${k}`, []])) };
  for (let b = 0; b < nBanks; b++) {
    const bankSeed = `${seed}|bank${b}`;
    const bank = makeBank(sc, rng(`${bankSeed}|bank`));
    const items = SKILLS.flatMap((_, k) => LEVELS.flatMap((l) => bank[k][l]));
    const { answers, prior } = cohortAnswers({ sc, seed: bankSeed, bank, n });
    const raw = estimateItems({ items, answers, prior, mode: 'raw', responsibility });
    const shrunk = Object.fromEntries(ks.map((k) => [k, estimateItems({ items, answers, prior, mode: 'shrink', k, responsibility })]));
    for (const it of items) {
      const truth = trueRates(sc, it);
      errors.label.push(err(levelParams(it.label), truth));
      errors.raw.push(err(raw.get(it.id), truth));
      for (const k of ks) errors[`shrink${k}`].push(err(shrunk[k].get(it.id), truth));
    }
  }
  return { nBanks, studentsPerBank: 6 * n, items: errors.label.length, errors };
}

/** Downstream check: shrinkage (k) estimates for an existing bank from a separate cohort with n answers per item */
export function estimateBank({ sc, seed, bank, n, k = 10 }) {
  const items = SKILLS.flatMap((_, kk) => LEVELS.flatMap((l) => bank[kk][l]));
  const { answers, prior } = cohortAnswers({ sc, seed, bank, n });
  const est = estimateItems({ items, answers, prior, mode: 'shrink', k });
  return new Map([...est].map(([id, e]) => [id, usable(e)]));
}
