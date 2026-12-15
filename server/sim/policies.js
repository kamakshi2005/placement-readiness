// Phase 5: question policies and the runners for studies A (assessment), B (practice) and D (hint discount).
// The engine parts are the app's own functions (selection, BKT update, retry rule, Module 3 planner).
import { bayesUpdate, likelihoods, levelParams, hintedParams, learnStep } from '../src/services/mastery/bkt.js';
import { masteryRange } from '../src/services/mastery/bkt.js';
import { selectNext, practiceLevel, needsStudyFirst } from '../src/services/adaptive/selection.js';
import { retryEligible } from '../src/services/adaptive/adaptiveSession.js';
import { pickTechnicalSkills } from '../src/services/interviewPlanner.js';
import { DIFFICULTY_BY_SOURCE } from '../src/config/interview.js';
import { PRIORS, WEIGHTS, MASTERED_AT } from '../src/config/mastery.js';
import { ADAPTIVE, LEVELS } from '../src/config/adaptive.js';
import { RETRY } from '../src/config/followups.js';
import { SKILLS, ITEMS_PER_LEVEL, makeStudent, answer, learn, studentSuccess } from './world.js';
import { rng } from './random.js';
import { masteryDecision } from '../src/services/mastery/decision.js';

export const DECIDED = { hi: 0.95, lo: 0.05 };
// Phase 5 was run before reliability/caps existed (Phase 7): its studies keep the full-trust update, so the
// published results reproduce. sim:reliability passes other settings through runAssessment's `update`.
export const PHASE5_UPDATE = { reliability: 1, maxOddsFactor: Infinity };
const K = SKILLS.length;
const IMPORTANCE_W = SKILLS.map((s) => ADAPTIVE.importance[s.importance]);
const IMPORTANCE_SUM = IMPORTANCE_W.reduce((a, b) => a + b, 0);

/** The Module 3 fixed plan for these skills: order of skills and difficulty, from the real planner */
export function fixedPlan() {
  const results = SKILLS.map((s) => ({ jdSkill: s.id, canonical: s.id, importance: s.importance, status: s.status }));
  return pickTechnicalSkills(results, K, 'gap').map(({ result, source }) => ({
    k: SKILLS.findIndex((s) => s.id === result.canonical),
    level: DIFFICULTY_BY_SOURCE[source],
  }));
}
const FIXED = fixedPlan();

/** Next item of (skill, label) for this student: slots 0..7 in order, then repeats as new attempts */
function nextItem(bank, used, k, label) {
  const key = k * 3 + LEVELS.indexOf(label);
  const n = used[key]++;
  return { item: bank[k][label][n % ITEMS_PER_LEVEL], attempt: Math.floor(n / ITEMS_PER_LEVEL) };
}

/** Non-adaptive policies: the t-th question (t = number of main questions asked so far) */
function baselinePick(policy, t, r) {
  if (policy === 'fixed') return FIXED[t % K];
  if (policy === 'fixed-medium') return { k: t % K, level: 'medium' };
  if (policy === 'random') return { k: Math.floor(r() * K), level: LEVELS[Math.floor(r() * 3)] };
  throw new Error(`Unknown policy ${policy}`);
}

const skillsFor = (p, asked, extra = {}) =>
  SKILLS.map((s, k) => ({ skill: s.id, name: s.id, importance: s.importance, p: p[k], askedThisSession: asked[k], ...extra[k] }));

// =====================================================================================================
// Study A: assessment (no learning)
// =====================================================================================================
/**
 * @param policy  'adaptive' | 'adaptive-est' | 'fixed' | 'fixed-medium' | 'random'
 * @param estParams  Map item id -> {guess, slip} (adaptive-est only)
 * @param confirmRule  EXPLORATORY (post hoc, 2026-12-02): adaptive selection uses the confirmation rule
 *                     (decision.js). Declared-mastery metrics (fmDecl*) are computed for every policy either way.
 * @param postConfirm  EXPLORATORY (2026-12-03, "decoupled" variant): at each recorded budget, on a copy of the
 *                     state, every skill with P >= 95 % that is not yet confirmed gets ONE hard confirming question
 *                     (the start of the next practice session; no learning in study A), then the rule decides.
 *                     Recorded as fmPostNum / declaredPost / brierPost; the assessment itself is unchanged.
 * @returns per-student arrays at each budget + per-step mean Brier + descriptive counts
 */
export function runAssessment({ sc, seed, policy, N, budgets, bank, estParams = null, rangeStudents = 0, rangeBudget = 10, confirmRule = false, postConfirm = false, update = PHASE5_UPDATE, movement = null }) {
  const W = update.reliability;
  const CAP = update.maxOddsFactor;
  const maxB = Math.max(...budgets);
  const at = Object.fromEntries(
    budgets.map((b) => [
      b,
      {
        brier: new Float64Array(N),
        brierW: new Float64Array(N),
        acc: new Float64Array(N),
        decided: new Float64Array(N),
        wrong: new Float64Array(N),
        fmNum: new Float64Array(N),
        fmDen: new Float64Array(N),
        fmDeclNum: new Float64Array(N), // declared mastered by the confirmation rule, truly not mastered
        declared: new Float64Array(N), // share of skills declared mastered by the rule
        fmPostNum: new Float64Array(N), // postConfirm: declared mastered after the confirming question, truly not
        declaredPost: new Float64Array(N),
        brierPost: new Float64Array(N),
        confirmAsked: new Float64Array(N), // confirming questions asked
      },
    ])
  );
  const stepBrier = new Float64Array(maxB);
  const calib = { p: new Float64Array(N * K), truth: new Uint8Array(N * K) }; // at rangeBudget
  const covered = [];
  const toAllDecided = [];
  const perLevel = { easy: 0, medium: 0, hard: 0 };
  const perSkill = new Array(K).fill(0);
  let asked20 = 0;

  for (let i = 0; i < N; i++) {
    const student = makeStudent(sc, seed, i);
    const truth = student.skills.map((s) => s.mastered);
    const p = SKILLS.map((s) => PRIORS[s.status]);
    const asked = new Array(K).fill(0);
    const used = new Array(K * 3).fill(0);
    const evidence = SKILLS.map(() => []);
    const steps = SKILLS.map(() => []);
    const confirmed = new Array(K).fill(false);
    const r = rng(`${seed}|${i}|policy`);
    let allDecidedAt = null;
    let ended = false;
    let snapshot = null;

    for (let t = 0; t < maxB; t++) {
      let pick = null;
      if (!ended) {
        if (policy === 'adaptive' || policy === 'adaptive-est') {
          const extra = confirmRule ? Object.fromEntries(confirmed.map((c, k) => [k, { confirmed: c }])) : {};
          // confirmRule = the 2026-12-02 version (confirming question INSIDE the assessment)
          const sel = selectNext({ goal: 'assess', skills: skillsFor(p, asked, extra), confirmInAssessment: confirmRule, update });
          if (sel) pick = { k: SKILLS.findIndex((s) => s.id === sel.skill), level: sel.level };
          else ended = true;
        } else pick = baselinePick(policy, t, r);
      }
      if (pick) {
        const { item, attempt } = nextItem(bank, used, pick.k, pick.level);
        const a = answer(sc, seed, student, pick.k, item, attempt);
        const params = estParams ? estParams.get(item.id) : levelParams(pick.level);
        const pBefore = p[pick.k];
        p[pick.k] = bayesUpdate(p[pick.k], likelihoods(a.score, params), a.confidence * W, CAP);
        if (movement) {
          movement.sum += Math.abs(p[pick.k] - pBefore);
          movement.n++;
        }
        steps[pick.k].push({ weight: a.confidence * W, kind: 'main', pBefore, pAfter: p[pick.k] });
        confirmed[pick.k] = masteryDecision(p[pick.k], steps[pick.k]).confirmed;
        asked[pick.k]++;
        evidence[pick.k].push({ score: a.score, weight: a.confidence, level: pick.level, params });
        if (t < 20) {
          perLevel[pick.level]++;
          perSkill[pick.k]++;
          asked20++;
        }
      }
      let b = 0;
      let dec = 0;
      for (let k = 0; k < K; k++) {
        b += (p[k] - (truth[k] ? 1 : 0)) ** 2;
        if (p[k] >= DECIDED.hi || p[k] <= DECIDED.lo) dec++;
      }
      stepBrier[t] += b / K;
      if (allDecidedAt == null && dec === K) allDecidedAt = t + 1;
      const m = at[t + 1];
      if (m) {
        let bw = 0, acc = 0, wrong = 0, fmN = 0, fmD = 0, fmDecl = 0, decl = 0;
        for (let k = 0; k < K; k++) {
          const y = truth[k] ? 1 : 0;
          bw += IMPORTANCE_W[k] * (p[k] - y) ** 2;
          if ((p[k] >= 0.5) === truth[k]) acc++;
          if ((p[k] >= DECIDED.hi && !truth[k]) || (p[k] <= DECIDED.lo && truth[k])) wrong++;
          if (confirmed[k]) decl++;
          if (!truth[k]) {
            fmD++;
            if (p[k] >= MASTERED_AT) fmN++;
            if (confirmed[k]) fmDecl++;
          }
        }
        m.brier[i] = b / K;
        m.brierW[i] = bw / IMPORTANCE_SUM;
        m.acc[i] = acc / K;
        m.decided[i] = dec / K;
        m.wrong[i] = wrong / K;
        m.fmNum[i] = fmN;
        m.fmDen[i] = fmD;
        m.fmDeclNum[i] = fmDecl;
        m.declared[i] = decl / K;
        if (postConfirm) {
          const p2 = p.slice();
          const used2 = used.slice();
          let fmP = 0, dP = 0, bP = 0, nAsk = 0;
          for (let k = 0; k < K; k++) {
            let conf = confirmed[k];
            if (!conf && p2[k] >= MASTERED_AT) {
              const { item, attempt } = nextItem(bank, used2, k, 'hard');
              const a = answer(sc, seed, student, k, item, attempt);
              const params = estParams ? estParams.get(item.id) : levelParams('hard');
              const pBefore = p2[k];
              p2[k] = bayesUpdate(p2[k], likelihoods(a.score, params), a.confidence * W, CAP);
              const st = [...steps[k], { weight: a.confidence * W, kind: 'main', pBefore, pAfter: p2[k] }];
              conf = masteryDecision(p2[k], st).confirmed;
              nAsk++;
            }
            if (conf) dP++;
            if (conf && !truth[k]) fmP++;
            bP += (p2[k] - (truth[k] ? 1 : 0)) ** 2;
          }
          m.fmPostNum[i] = fmP;
          m.declaredPost[i] = dP / K;
          m.brierPost[i] = bP / K;
          m.confirmAsked[i] = nAsk;
        }
      }
      if (t + 1 === rangeBudget) {
        for (let k = 0; k < K; k++) {
          calib.p[i * K + k] = p[k];
          calib.truth[i * K + k] = truth[k] ? 1 : 0;
        }
        if (i < rangeStudents) snapshot = evidence.map((e) => e.slice());
      }
    }
    if (allDecidedAt != null) toAllDecided.push(allDecidedAt);
    // range coverage (secondary): the middle-80 % range is on the truth's side. adaptive-est is skipped: the
    // app's range uses level parameters, which this variant replaces.
    if (snapshot && !estParams) {
      for (let k = 0; k < K; k++) {
        const rg = masteryRange(PRIORS[SKILLS[k].status], snapshot[k], { seed: `${seed}|${i}|${k}` });
        covered.push(truth[k] ? rg.high >= 0.5 : rg.low < 0.5);
      }
    }
  }
  return {
    at,
    stepBrier: Array.from(stepBrier, (x) => x / N),
    calib,
    rangeCoverage: covered.length ? covered.filter(Boolean).length / covered.length : null,
    allDecided: { share: toAllDecided.length / N, median: median(toAllDecided) },
    questionsPerLevel: Object.fromEntries(Object.entries(perLevel).map(([l, c]) => [l, c / Math.max(1, asked20)])),
    questionsPerSkill: perSkill.map((c) => c / N),
  };
}

function median(xs) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
}

// =====================================================================================================
// Study B: practice (with learning)
// =====================================================================================================
/**
 * @param policy    'adaptive-scaffold' | 'adaptive-plain' | 'fixed' | 'fixed-medium' | 'random'
 * @param learning  'L-flat' | 'L-zone'
 * @param lift      true hint lift (M5)
 */
export function runPractice({ sc, seed, policy, N, bank, learning, lift, budget = 10, learningModels }) {
  const gain = new Float64Array(N);
  const brier = new Float64Array(N);
  let mains = 0, firstGood = 0, finalGood = 0, retries = 0, zoneEvents = 0, learnEvents = 0, questions = 0;
  const adaptive = policy.startsWith('adaptive');
  const scaffold = policy === 'adaptive-scaffold';
  const required = SKILLS.map((s, k) => (s.importance === 'required' ? k : -1)).filter((k) => k >= 0);

  for (let i = 0; i < N; i++) {
    const student = makeStudent(sc, seed, i);
    const before = student.skills.filter((s) => s.mastered).length;
    const p = SKILLS.map((s) => PRIORS[s.status]);
    const asked = new Array(K).fill(0);
    const mainCount = new Array(K).fill(0);
    const feedback = new Array(K).fill(false);
    const learnIdx = new Array(K).fill(0);
    const used = new Array(K * 3).fill(0);
    const qs = [];
    const stopped = new Set();
    const targets = required.filter((k) => p[k] < MASTERED_AT);
    const r = rng(`${seed}|${i}|policy`);
    let lastSkill = null;
    let t = 0;

    while (qs.length < budget) {
      let pick;
      if (adaptive) {
        for (const k of targets) if (!stopped.has(k) && needsStudyFirst(mainCount[k], p[k])) stopped.add(k);
        const sel = selectNext({
          goal: 'practice',
          skills: targets.map((k) => ({ skill: SKILLS[k].id, name: SKILLS[k].id, importance: SKILLS[k].importance, p: p[k], askedThisSession: asked[k], stopped: stopped.has(k) })),
          lastSkill,
          update: PHASE5_UPDATE,
        });
        if (!sel) break;
        pick = { k: SKILLS.findIndex((s) => s.id === sel.skill), level: sel.level };
      } else pick = baselinePick(policy, t, r);
      t++;
      const { k, level } = pick;
      const st = student.skills[k];
      const pSel = p[k];
      const { item, attempt } = nextItem(bank, used, k, level);
      const a1 = answer(sc, seed, student, k, item, attempt);
      const pTrace = feedback[k] ? learnStep(p[k], ADAPTIVE.learnPerQuestion) : p[k];
      p[k] = bayesUpdate(pTrace, likelihoods(a1.score, levelParams(level)), a1.confidence);
      asked[k]++;
      mainCount[k]++;
      mains++;
      const question = { kind: 'main', itemId: item.id, canonicalSkills: [SKILLS[k].id], selection: { pBefore: pSel } };
      qs.push(question);
      let good = a1.score >= 60;
      if (good) firstGood++;

      // would a retry be offered after a failure? (ex ante, for L-zone) and is one offered now?
      const offerIfFail = scaffold && retryEligible({ question, answer: { status: 'answered', text: 'x' }, evaluation: { score: 0 }, questions: qs, maxQuestions: budget });
      const chance = learning === 'L-zone' && !st.mastered ? zoneChance(sc, item, st, offerIfFail, lift) : null;
      if (scaffold && retryEligible({ question, answer: { status: 'answered', text: 'x' }, evaluation: { score: a1.score }, questions: qs, maxQuestions: budget })) {
        const a2 = answer(sc, seed, student, k, item, attempt, { hinted: true, lift });
        p[k] = bayesUpdate(p[k], likelihoods(a2.score, hintedParams(levelParams(level))), a2.confidence * WEIGHTS.retry);
        asked[k]++;
        retries++;
        qs.push({ kind: 'retry', canonicalSkills: [SKILLS[k].id] });
        if (a2.score >= 60) good = true;
      }
      if (good) finalGood++;
      feedback[k] = true;

      // true learning, once per main question after its feedback
      if (!st.mastered) {
        let rate;
        if (learning === 'L-flat') rate = learningModels['L-flat'].rate;
        else {
          const z = learningModels['L-zone'];
          const inZone = chance >= z.zone[0] && chance <= z.zone[1];
          if (inZone) zoneEvents++;
          rate = inZone ? z.inZone : z.outside;
        }
        learnEvents++;
        if (rng(`${seed}|${i}|learn|${k}|${learnIdx[k]}`)() < rate) learn(sc, st);
      }
      learnIdx[k]++;
      lastSkill = SKILLS[k].id;
    }
    questions += qs.length;
    gain[i] = (student.skills.filter((s) => s.mastered).length - before) / K;
    brier[i] = p.reduce((tot, x, k) => tot + (x - (student.skills[k].mastered ? 1 : 0)) ** 2, 0) / K;
  }
  return {
    gain,
    brier,
    practice: {
      questionsPerStudent: questions / N,
      mainsPerStudent: mains / N,
      retriesPerStudent: retries / N,
      firstAttemptSuccess: firstGood / mains,
      successWithRetry: finalGood / mains,
      zoneShare: learning === 'L-zone' ? zoneEvents / Math.max(1, learnEvents) : null,
    },
  };
}

/** L-zone: true chance of finally succeeding on the question (incl. the hinted retry if it would be offered) */
function zoneChance(sc, item, st, offerIfFail, lift) {
  const p1 = studentSuccess(sc, item, st);
  if (!offerIfFail) return p1;
  return p1 + (1 - p1) * studentSuccess(sc, item, st, { hinted: true, lift });
}

// =====================================================================================================
// Study D: hint discount (one weak skill, practice with retries, L-flat learning)
// =====================================================================================================
const HANDLINGS = ['discounted', 'unaided', 'ignored'];

export function runHint({ sc, seed, N, bank, lift, mainQuestions = 6, learnRate = 0.05 }) {
  const brier = Object.fromEntries(HANDLINGS.map((h) => [h, new Float64Array(N)]));
  const acc = Object.fromEntries(HANDLINGS.map((h) => [h, 0]));
  const fm = Object.fromEntries(HANDLINGS.map((h) => [h, 0]));
  let nonMasters = 0, retries = 0;
  for (let i = 0; i < N; i++) {
    const k = i % 2 ? 0 : 1; // s0 missing / s1 partial, alternating
    const student = makeStudent(sc, seed, i);
    const st = student.skills[k];
    const p = Object.fromEntries(HANDLINGS.map((h) => [h, PRIORS[SKILLS[k].status]]));
    const used = new Array(K * 3).fill(0);
    for (let m = 0; m < mainQuestions && p.discounted < MASTERED_AT; m++) {
      const pSel = p.discounted; // the app chooses with its own (discounted) belief
      const level = practiceLevel(pSel);
      const { item, attempt } = nextItem(bank, used, k, level);
      const a1 = answer(sc, seed, student, k, item, attempt);
      for (const h of HANDLINGS) {
        const pt = m > 0 ? learnStep(p[h], ADAPTIVE.learnPerQuestion) : p[h];
        p[h] = bayesUpdate(pt, likelihoods(a1.score, levelParams(level)), a1.confidence);
      }
      // the app's retry rule (thresholds from RETRY); no per-skill session cap here, as in sim:scaffold
      if (pSel < RETRY.belowP && a1.score < RETRY.belowScore) {
        retries++;
        const a2 = answer(sc, seed, student, k, item, attempt, { hinted: true, lift });
        p.discounted = bayesUpdate(p.discounted, likelihoods(a2.score, hintedParams(levelParams(level))), a2.confidence * WEIGHTS.retry);
        p.unaided = bayesUpdate(p.unaided, likelihoods(a2.score, levelParams(level)), a2.confidence);
      }
      if (!st.mastered && rng(`${seed}|${i}|learn|${k}|${m}`)() < learnRate) learn(sc, st);
    }
    const y = st.mastered ? 1 : 0;
    if (!y) nonMasters++;
    for (const h of HANDLINGS) {
      brier[h][i] = (p[h] - y) ** 2;
      if ((p[h] >= 0.5) === st.mastered) acc[h]++;
      if (!y && p[h] >= MASTERED_AT) fm[h]++;
    }
  }
  return {
    brier,
    accuracy: Object.fromEntries(HANDLINGS.map((h) => [h, acc[h] / N])),
    falseMastery: Object.fromEntries(HANDLINGS.map((h) => [h, fm[h] / Math.max(1, nonMasters)])),
    retriesPerStudent: retries / N,
  };
}
