// Phase 9: HR mastery per HR skill (hr:<id>), from the answers of HR PRACTICE sessions only. Fixed-interview HR
// questions carry no HR skill and stay out (D8). Pure functions; the database loading is in masteryService.
//
// Evidence per answer (scored, not "not reached"):
//   weight = scoring confidence × (skipped ½) × (retry ½, read with the hinted guess) × RELIABILITY.hr.reliability
//   cap    = RELIABILITY.hr.maxOddsFactor (one answer changes the odds by at most × / ÷ cap)
//   level  = HR.level (one level, medium)
//   learnBefore = HR.learnAfterFeedback when the previous answer's feedback on the skill was shown before this
//                 answer, or HR.learnAfterCard when the skill's guide card was read in between (the larger)
// PRACTICE ONLY (reliability 0, the eval failed, D5): weight 0 AND no learning steps, so P stays at the prior and
// the snapshot carries practice numbers (answers, mean, last, best main-answer scores) instead.
import { HR, HR_SKILLS, hrKey } from '../../config/domains.js';
import { reliabilityFor, HR_PRACTICE_ONLY } from '../../config/reliability.js';
import { WEIGHTS, MASTERED_AT, RANGE } from '../../config/mastery.js';
import { traceSkill, masteryRange } from '../mastery/bkt.js';
import { masteryDecision } from '../mastery/decision.js';

const time = (d) => (d ? new Date(d).getTime() : null);

/**
 * @param sessions   HR practice sessions [{ _id, createdAt, questions: [{ index, hrSkill, kind, text }] }]
 * @param answers    their scored answers [{ _id, session, questionIndex, status, score, scoreConfidence, shownAt, feedbackShownAt, evaluation }]
 * @param cardViews  LessonView docs of kind hr_card with learn: true [{ skill, closedAt }]
 * @returns Map hr:<id> -> evidence [{ … }]
 */
export function buildHrEvidence({ sessions, answers, cardViews = [], reliability = reliabilityFor('hr'), practiceOnly = HR_PRACTICE_ONLY }) {
  const bySession = new Map();
  for (const a of answers) {
    const k = String(a.session);
    if (!bySession.has(k)) bySession.set(k, []);
    bySession.get(k).push(a);
  }
  const out = new Map();
  const last = new Map(); // skill -> last answer
  for (const s of [...sessions].sort((a, b) => time(a.createdAt) - time(b.createdAt))) {
    for (const a of (bySession.get(String(s._id)) || []).sort((x, y) => x.questionIndex - y.questionIndex)) {
      const q = s.questions.find((x) => x.index === a.questionIndex);
      if (!q?.hrSkill || !a.evaluation || a.status === 'not_reached') continue;
      const skill = hrKey(q.hrSkill);
      const kind = q.kind || 'main';
      const askedAt = time(a.shownAt) ?? time(s.createdAt);
      const prev = last.get(skill);
      let learnBefore = 0;
      if (!practiceOnly && kind === 'main') {
        if (prev?.feedbackShownAt && time(prev.feedbackShownAt) < askedAt) learnBefore = HR.learnAfterFeedback;
        const after = prev ? time(prev.shownAt) ?? -Infinity : -Infinity;
        if (cardViews.some((v) => v.skill === skill && time(v.closedAt) > after && time(v.closedAt) < askedAt)) learnBefore = Math.max(learnBefore, HR.learnAfterCard);
      }
      const parts = {
        confidence: a.scoreConfidence ?? 1,
        share: 1,
        skipped: a.status === 'skipped' ? WEIGHTS.skipped : 1,
        repeat: 1,
        dependent: kind === 'retry' ? WEIGHTS.retry : 1,
        reliability: practiceOnly ? 0 : reliability.reliability,
      };
      if (!out.has(skill)) out.set(skill, []);
      out.get(skill).push({
        answer: a._id,
        session: s._id,
        questionIndex: a.questionIndex,
        question: q.text,
        status: a.status,
        score: a.status === 'skipped' ? 0 : a.score ?? 0,
        weight: parts.confidence * parts.skipped * parts.dependent * parts.reliability,
        weightParts: parts,
        cap: reliability.maxOddsFactor,
        learnBefore: learnBefore || false,
        level: HR.level,
        kind,
        hinted: kind === 'retry',
        at: a.shownAt || s.createdAt,
      });
      last.set(skill, a);
    }
  }
  return out;
}

/** Practice numbers per skill from MAIN answers (a retry is the same question again) */
export function practiceStats(evidence) {
  const mains = evidence.filter((e) => e.kind === 'main' && e.status !== 'not_reached');
  if (!mains.length) return { answers: 0 };
  const scores = mains.map((e) => e.score);
  return { answers: mains.length, mean: Math.round(scores.reduce((t, x) => t + x, 0) / scores.length), last: scores.at(-1), best: Math.max(...scores) };
}

/** SkillMastery documents (domain 'hr') for every HR skill that has evidence */
export function hrSnapshots(userId, { sessions, answers, cardViews = [], practiceOnly = HR_PRACTICE_ONLY }) {
  const reliability = reliabilityFor('hr');
  const bySkill = buildHrEvidence({ sessions, answers, cardViews, reliability, practiceOnly });
  const docs = [];
  for (const s of HR_SKILLS) {
    const skill = hrKey(s.id);
    const evidence = bySkill.get(skill);
    if (!evidence) continue;
    const trace = traceSkill(HR.prior, evidence);
    const decision = masteryDecision(trace.p, trace.steps);
    docs.push({
      user: userId,
      skill,
      name: s.name,
      domain: 'hr',
      prior: HR.prior,
      priorSource: 'hr_default',
      p: trace.p,
      range: masteryRange(HR.prior, evidence, { seed: `${userId}|${skill}` }),
      status: practiceOnly ? 'not_yet' : decision.status,
      confirmed: practiceOnly ? false : decision.confirmed,
      unaidedAnswers: decision.unaidedAnswers,
      answers: evidence.length,
      uncertainAnswers: evidence.filter((e) => e.weightParts.confidence < 0.9).length,
      evidence: trace.steps,
      practiceOnly,
      practice: practiceStats(evidence),
      params: { HR, reliability, MASTERED_AT, RANGE: { draws: RANGE.draws, percentiles: RANGE.percentiles }, practiceOnly },
    });
  }
  return docs;
}
