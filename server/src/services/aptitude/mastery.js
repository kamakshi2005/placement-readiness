// Phase 7 (C2/D3): aptitude mastery = the same BKT engine with aptitude's own parameters (config/domains.js).
// Evidence is binary (right / wrong, checked in code): L = [1 − slip, guess] for a right answer, [slip, 1 − guess]
// for a wrong one. Reliability 1.0, no cap (config/reliability.js): one answer moves the odds by at most
// ×3.7 (right, easy) or ÷9.4 (wrong, easy; ÷7.5 medium). After every answer the worked solution is shown, so the practice
// learning step applies before the next answer on the same topic (learnBefore). Timed-out answers count as wrong
// at half weight (the existing rule for skipped answers). Pure functions, unit-tested.
import { bayesUpdate, learnStep, seededRandom, percentile } from '../mastery/bkt.js';
import { masteryDecision } from '../mastery/decision.js';
import { APTITUDE, APTITUDE_TOPICS, aptitudeKey } from '../../config/domains.js';
import { reliabilityFor } from '../../config/reliability.js';
import { MASTERED_AT } from '../../config/mastery.js';

export const BASE = { guess: APTITUDE.guess, slipFactor: 1, learn: APTITUDE.learnPerQuestion };
const LEVELS = ['easy', 'medium', 'hard'];

/** guess/slip of one question level under a parameter set (draws scale all slips by the same factor) */
export function aptParams(level, params = BASE) {
  const slip = Math.min(0.45, (APTITUDE.slip[level] ?? APTITUDE.slip.medium) * params.slipFactor);
  return { guess: params.guess, slip };
}

export const aptLikelihoods = (correct, { guess, slip }) => (correct ? [1 - slip, guess] : [slip, 1 - guess]);

/**
 * @param evidence [{ correct, level, weight, learnBefore }] in time order
 * @returns { p, steps: [{ ...ev, pBefore, pAfter }] }
 */
export function traceTopic(prior, evidence, params = BASE) {
  const { reliability, maxOddsFactor } = reliabilityFor('aptitude');
  let p = prior;
  const steps = [];
  for (const ev of evidence) {
    if (ev.learnBefore) p = learnStep(p, params.learn);
    const pBefore = p;
    if (ev.weight > 0) p = bayesUpdate(p, aptLikelihoods(ev.correct ?? ev.score >= 50, aptParams(ev.level, params)), ev.weight * reliability, maxOddsFactor);
    steps.push({ ...ev, pBefore, pAfter: p });
  }
  return { p, steps };
}

/** Plausible aptitude parameter sets (C2): guess 0.20–0.35, slip 0.03–0.20 (medium), prior ×0.5–2, learn 0.02–0.10 */
export function drawAptitudeParams(seed, range = APTITUDE.range) {
  const rnd = seededRandom(seed);
  const u = ([lo, hi]) => lo + (hi - lo) * rnd();
  return Array.from({ length: range.draws }, () => ({
    params: { guess: u(range.guess), slipFactor: u(range.slip) / APTITUDE.slip.medium, learn: u(range.learn) },
    priorFactor: u(range.priorFactor),
  }));
}

export function traceWithAptDraw(prior, evidence, { params, priorFactor }) {
  return traceTopic(Math.min(0.9, Math.max(0.02, prior * priorFactor)), evidence, params).p;
}

export function topicRange(prior, evidence, seed) {
  const ps = drawAptitudeParams(seed).map((d) => traceWithAptDraw(prior, evidence, d)).sort((a, b) => a - b);
  return { low: percentile(ps, APTITUDE.range.percentiles[0]), high: percentile(ps, APTITUDE.range.percentiles[1]) };
}

/** Chance of a right answer at this level, given P(mastered) */
export const aptPredictedSuccess = (p, level, params = BASE) => {
  const { guess, slip } = aptParams(level, params);
  return p * (1 - slip) + (1 - p) * guess;
};

/** Practice level: predicted success closest to the ~70 % target (as the technical practice goal) */
export function aptPracticeLevel(p, target = 0.7) {
  return LEVELS.reduce((best, l) => (Math.abs(aptPredictedSuccess(p, l) - target) < Math.abs(aptPredictedSuccess(p, best) - target) ? l : best));
}

/**
 * Aptitude evidence per topic from the student's aptitude sessions (oldest first). Only answered questions count.
 * learnBefore: the worked solution of an earlier answer on the same topic was shown (it always is, after answering).
 */
export function buildAptitudeEvidence(sessions) {
  const byTopic = new Map();
  const ordered = [...sessions].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  for (const s of ordered) {
    for (const q of s.questions || []) {
      if (q.chosenIndex == null && !q.timedOut) continue;
      if (!byTopic.has(q.topic)) byTopic.set(q.topic, []);
      const list = byTopic.get(q.topic);
      list.push({
        session: s._id,
        questionIndex: q.index,
        question: q.stem,
        level: q.level,
        correct: !!q.correct,
        score: q.correct ? 100 : 0, // for the shared "why" log and charts
        status: q.timedOut ? 'timed_out' : 'answered',
        weight: q.timedOut ? 0.5 : 1,
        weightParts: { confidence: 1, share: 1, skipped: q.timedOut ? 0.5 : 1, repeat: 1, reliability: reliabilityFor('aptitude').reliability },
        learnBefore: list.length > 0,
        kind: 'main',
        at: q.answeredAt,
      });
    }
  }
  return byTopic;
}

/** SkillMastery documents for every practised topic */
export function aptitudeSnapshots(userId, sessions) {
  const docs = [];
  for (const [topic, evidence] of buildAptitudeEvidence(sessions)) {
    const t = APTITUDE_TOPICS.find((x) => x.id === topic);
    if (!t) continue;
    const skill = aptitudeKey(topic);
    const { p, steps } = traceTopic(APTITUDE.prior, evidence);
    const decision = masteryDecision(p, steps);
    docs.push({
      user: userId,
      skill,
      name: t.name,
      domain: 'aptitude',
      prior: APTITUDE.prior,
      priorSource: 'aptitude',
      p,
      range: topicRange(APTITUDE.prior, evidence, `${userId}|${skill}`),
      status: decision.status,
      confirmed: decision.confirmed,
      unaidedAnswers: decision.unaidedAnswers,
      answers: evidence.length,
      uncertainAnswers: 0,
      evidence: steps,
      params: { APTITUDE, MASTERED_AT, reliability: reliabilityFor('aptitude') },
    });
  }
  return docs;
}
