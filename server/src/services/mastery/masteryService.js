// Computes and stores every skill's mastery for one student (Phase 2).
// No generation calls: only embeddings for the near-duplicate check (cached in LlmCache).
import LessonView from '../../models/LessonView.js';
import Analysis from '../../models/Analysis.js';
import InterviewSession from '../../models/InterviewSession.js';
import Answer from '../../models/Answer.js';
import SkillMastery from '../../models/SkillMastery.js';
import { cachedEmbed } from '../aiCache.js';
import { cosine } from '../matcher.js';
import { normalizeText } from '../../utils/normalizeText.js';
import { buildEvidence, priorFor } from './evidence.js';
import { traceSkill, masteryRange } from './bkt.js';
import { masteryDecision } from './decision.js';
import { HINT, followUpAffectsMastery } from '../../config/followups.js';
import AptitudeSession from '../../models/AptitudeSession.js';
import { aptitudeSnapshots } from '../aptitude/mastery.js';
import { hrSnapshots } from '../hr/mastery.js';
import { PARAMS, CURVES, WEIGHTS, PRIORS, MASTERED_AT, NEAR_DUPLICATE_COSINE, RANGE, CONFIRM } from '../../config/mastery.js';

/** Near-duplicate test over all question texts: same normalised text, or embedding cosine ≥ cut-off */
export async function duplicateChecker(texts) {
  const unique = [...new Set(texts)];
  let vec = new Map();
  if (unique.length > 1) {
    try {
      const vectors = await cachedEmbed(unique);
      vec = new Map(unique.map((t, i) => [t, vectors[i]]));
    } catch (e) {
      // embeddings unavailable (quota / offline): fall back to exact-text repeats only
      console.warn('[mastery] near-duplicate embeddings unavailable:', e.message);
    }
  }
  const norm = (t) => normalizeText(t).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '');
  return (a, b) => norm(a) === norm(b) || (vec.has(a) && vec.has(b) && cosine(vec.get(a), vec.get(b)) >= NEAR_DUPLICATE_COSINE);
}

/**
 * Recompute one student's skills from scratch and store the snapshots.
 * Phase 7: `domains` = which kinds to recompute (default both). Each domain only replaces ITS OWN snapshots, so a
 * technical recompute can never delete aptitude snapshots and the other way round (tests in phase7.db.test.js).
 * An aptitude answer recomputes only aptitude (pure code, a few ms; no embeddings).
 */
export async function recomputeMastery(userId, { domains = ['technical', 'aptitude', 'hr'] } = {}) {
  const docs = [];
  if (domains.includes('technical')) docs.push(...(await technicalSnapshots(userId)));
  if (domains.includes('aptitude')) {
    const aptSessions = await AptitudeSession.find({ user: userId })
      .select('createdAt questions.index questions.topic questions.level questions.stem questions.chosenIndex questions.correct questions.timedOut questions.answeredAt')
      .lean();
    docs.push(...aptitudeSnapshots(userId, aptSessions));
  }
  if (domains.includes('hr')) docs.push(...(await hrSnapshotsFor(userId)));

  await storeSnapshots(userId, domains, docs);
  return docs;
}

/**
 * Replace this student's snapshots of the given domains with `docs` (skills no longer present are removed).
 * The delete and the upserts touch disjoint skills, so they run in parallel (one round trip to Atlas).
 */
export async function storeSnapshots(userId, domains, docs) {
  await Promise.all([
    ...domains.map((domain) =>
      SkillMastery.deleteMany({ user: userId, skill: { $nin: docs.filter((d) => d.domain === domain).map((d) => d.skill) }, domain: domain === 'technical' ? { $in: ['technical', null] } : domain })
    ),
    // throwOnValidationError: by default Mongoose 8 bulkWrite SILENTLY SKIPS documents that fail
    // validation — that once lost every mastery snapshot without an error. Fail loudly instead.
    docs.length &&
      SkillMastery.bulkWrite(
        docs.map((d) => ({ replaceOne: { filter: { user: userId, skill: d.skill }, replacement: d, upsert: true } })),
        { throwOnValidationError: true }
      ),
  ]);
}

/** Phase 9: HR skills, from HR practice sessions only (D8) */
async function hrSnapshotsFor(userId) {
  const sessions = await InterviewSession.find({ user: userId, 'adaptive.domain': 'hr' }).select('createdAt questions.index questions.hrSkill questions.kind questions.text').lean();
  if (!sessions.length) return [];
  const [answers, cardViews] = await Promise.all([
    Answer.find({ user: userId, session: { $in: sessions.map((s) => s._id) }, evaluation: { $exists: true } }).lean(),
    LessonView.find({ user: userId, kind: 'hr_card', learn: true }).select('skill closedAt').lean(),
  ]);
  return hrSnapshots(userId, { sessions, answers, cardViews });
}

/** Technical skills (interview answers), Phases 2–7 */
async function technicalSnapshots(userId) {
  const [sessions, answers, analyses] = await Promise.all([
    // ALL sessions, including the one in progress: adaptive sessions score each answer immediately.
    // (Fixed interviews in progress have no scored answers yet, and only scored answers count.)
    InterviewSession.find({ user: userId, 'adaptive.domain': { $ne: 'hr' } }).select('createdAt resultsViewedAt questions.index questions.category questions.skills questions.text questions.difficulty questions.kind questions.followUp.purpose').lean(),
    Answer.find({ user: userId, evaluation: { $exists: true } }).lean(),
    Analysis.find({ user: userId }).select('createdAt results.jdSkill results.canonical results.status').lean(),
  ]);

  // retries repeat their main question's text on purpose: they are discounted by their own rule
  const isNearDuplicate = await duplicateChecker(sessions.flatMap((s) => s.questions.filter((q) => q.kind !== 'retry').map((q) => q.text)));
  // Phase 8: lessons the student read (learning step before the next answer on the skill)
  const lessonViews = await LessonView.find({ user: userId, learn: true }).select('skill kind shownAt closedAt learn').lean();
  const bySkill = buildEvidence({ sessions, answers, isNearDuplicate, lessonViews });

  const docs = [];
  for (const [skill, { name, evidence }] of bySkill) {
    const { prior, source, name: jdName } = priorFor(skill, analyses);
    const cont = traceSkill(prior, evidence);
    const thr = traceSkill(prior, evidence, { model: 'threshold' });
    const range = masteryRange(prior, evidence, { seed: `${userId}|${skill}` });
    const decision = masteryDecision(cont.p, cont.steps);
    docs.push({
      user: userId,
      skill,
      name: jdName || name, // the JD's wording if the skill came from an analysis
      domain: 'technical',
      prior,
      priorSource: source,
      p: cont.p,
      range,
      pThreshold: thr.p,
      status: decision.status, // 'confirming' = P ≥ 95 % but not yet confirmed (decision.js)
      confirmed: decision.confirmed,
      unaidedAnswers: decision.unaidedAnswers,
      answers: evidence.length,
      uncertainAnswers: evidence.filter((e) => e.weightParts.confidence < 0.9).length,
      evidence: cont.steps,
      params: { PARAMS, CURVES, WEIGHTS, PRIORS, MASTERED_AT, NEAR_DUPLICATE_COSINE, RANGE: { draws: RANGE.draws, percentiles: RANGE.percentiles }, HINT, CONFIRM, followUpsCount: followUpAffectsMastery() },
    });
  }

  return docs;
}
