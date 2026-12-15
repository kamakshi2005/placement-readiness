// Computes and stores every skill's mastery for one student (Phase 2).
// No generation calls: only embeddings for the near-duplicate check (cached in LlmCache).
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
import { APTITUDE_ENABLED } from '../../config/domains.js';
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

/** Recompute all skills of one student from scratch and store the snapshots. */
export async function recomputeMastery(userId) {
  const [sessions, answers, analyses] = await Promise.all([
    // ALL sessions, including the one in progress: adaptive sessions score each answer immediately.
    // (Fixed interviews in progress have no scored answers yet, and only scored answers count.)
    InterviewSession.find({ user: userId }).select('createdAt resultsViewedAt questions.index questions.category questions.skills questions.text questions.difficulty questions.kind questions.followUp.purpose').lean(),
    Answer.find({ user: userId, evaluation: { $exists: true } }).lean(),
    Analysis.find({ user: userId }).select('createdAt results.jdSkill results.canonical results.status').lean(),
  ]);

  // retries repeat their main question's text on purpose: they are discounted by their own rule
  const isNearDuplicate = await duplicateChecker(sessions.flatMap((s) => s.questions.filter((q) => q.kind !== 'retry').map((q) => q.text)));
  const bySkill = buildEvidence({ sessions, answers, isNearDuplicate });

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

  // replace this student's snapshots (skills no longer present are removed). Phase 7: ONE pass gathers every
  // domain's evidence; when aptitude evidence is added (Part D) it must be built above, in this same pass, or this
  // line would delete the aptitude snapshots (test: mastery keeps non-technical snapshots).
  await SkillMastery.deleteMany({ user: userId, skill: { $nin: docs.map((d) => d.skill) }, ...(APTITUDE_ENABLED ? {} : { domain: { $in: ['technical', null] } }) });
  if (docs.length) {
    // throwOnValidationError: by default Mongoose 8 bulkWrite SILENTLY SKIPS documents that fail
    // validation — that once lost every mastery snapshot without an error. Fail loudly instead.
    await SkillMastery.bulkWrite(
      docs.map((d) => ({ replaceOne: { filter: { user: userId, skill: d.skill }, replacement: d, upsert: true } })),
      { throwOnValidationError: true }
    );
  }
  return docs;
}
