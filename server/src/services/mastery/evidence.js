// Turns a student's interviews + scored answers into weighted BKT evidence per skill.
// Pure function (the database loading and the embedding-based duplicate check are done by the
// caller), so every rule here is unit-tested.
//
// Rules (Phase 2 plan):
//  - skills are canonicalised with the Module 2 alias map ("Node", "NodeJS", "Node.js" -> node.js)
//  - not-reached answers are no evidence; HR questions test no technical skill -> skipped
//  - skipped answers count as score 0 at weight WEIGHTS.skipped
//  - a question testing k > 1 skills gives each skill WEIGHTS.multiSkillShare
//  - weight is multiplied by the answer's scoring confidence (0–1)
//  - a near-duplicate of a question the student had ALREADY SEEN (results viewed or model answer
//    opened, whichever was first) gets WEIGHTS.nearDuplicate — only compared with seen questions
//    that share a skill (calibration: different-skill pairs can be as similar as real repeats)
//  - learning (learnBefore) only between interviews: the previous interview that tested the skill
//    had its results viewed before this interview started
//  - Phase 3: inside a PRACTICE session, feedback is shown after every answer, so learning
//    (ADAPTIVE.learnPerQuestion) also applies between two answers on the same skill once the first
//    answer's feedback was shown; that feedback also makes the question "seen" right away
//  - Phase 3: each evidence item carries its question's difficulty level (difficulty-aware BKT)
//  - Phase 4: a hinted second attempt (kind 'retry') is NOT independent of the first attempt and was
//    helped by a hint: weight × WEIGHTS.retry and read with a raised guess (hinted: true, bkt.js)
//  - Phase 4: a probing follow-up (kind 'followup') counts only if FOLLOWUP_AFFECTS_MASTERY=true, then
//    weight × WEIGHTS.followUp; a 'missing' follow-up names the area, so it is also read as hinted
//  - Phase 4: no learning step right before a retry or a follow-up (they come before any feedback)
//  - Phase 8: a lesson (or simpler re-teach) the student READ (LessonView.learn) between the previous answer on the
//    skill and this one applies its learning step (TEACH.learn); the larger of that and any feedback step is used
//  - Phase 7: interview answers are TECHNICAL evidence: weight × the technical reliability, and one answer
//    can change the odds of "mastered" by at most × / ÷ maxOddsFactor (config/reliability.js)
// ASSUMPTION: answers within one interview are independent evidence (documented in CLAUDE.md).
import { canonicalSkill } from '../skillNames.js';
import { PRIORS, WEIGHTS } from '../../config/mastery.js';
import { ADAPTIVE } from '../../config/adaptive.js';
import { followUpAffectsMastery } from '../../config/followups.js';
import { reliabilityFor } from '../../config/reliability.js';
import { lessonLearnStep } from '../teach/flow.js';

const time = (d) => (d ? new Date(d).getTime() : null);

/**
 * @param sessions  [{ _id, createdAt, resultsViewedAt, questions: [{ index, category, skills, text }] }]
 * @param answers   [{ session, questionIndex, status, score, scoreConfidence, shownAt, referenceShownAt, evaluation }]
 * @param isNearDuplicate (textA, textB) => boolean
 * @returns Map canonicalSkill -> { name, evidence: [{ score, weight, weightParts, session, learnBefore, … }] }
 */
export function buildEvidence({ sessions, answers, isNearDuplicate = () => false, followUpsCount = followUpAffectsMastery(), reliability = reliabilityFor('technical'), lessonViews = [] }) {
  const viewsBySkill = new Map();
  for (const v of lessonViews) {
    if (!viewsBySkill.has(v.skill)) viewsBySkill.set(v.skill, []);
    viewsBySkill.get(v.skill).push(v);
  }
  const ordered = [...sessions].sort((a, b) => time(a.createdAt) - time(b.createdAt));
  const answersBySession = new Map();
  for (const a of answers) {
    const k = String(a.session);
    if (!answersBySession.has(k)) answersBySession.set(k, []);
    answersBySession.get(k).push(a);
  }

  const bySkill = new Map();
  const lastSessionOfSkill = new Map(); // skill -> the last session (object) that gave evidence
  const lastAnswerOfSkill = new Map(); // skill -> the last answer that gave evidence
  const seen = []; // questions the student has seen the answers to: { text, seenAt }

  for (const s of ordered) {
    const sAnswers = (answersBySession.get(String(s._id)) || []).sort((a, b) => a.questionIndex - b.questionIndex);
    for (const a of sAnswers) {
      const q = s.questions.find((x) => x.index === a.questionIndex);
      if (!q || !a.evaluation || a.status === 'not_reached' || q.category === 'hr') continue;
      const kind = q.kind || 'main';
      if (kind === 'followup' && !followUpsCount) continue; // scored and shown, but no mastery evidence yet
      const skills = [...new Set((q.skills || []).map(canonicalSkill).filter(Boolean))];
      if (!skills.length) continue;

      const askedAt = time(a.shownAt) ?? time(s.createdAt);
      const repeat = seen.some((x) => x.seenAt < askedAt && x.skills.some((k) => skills.includes(k)) && isNearDuplicate(q.text, x.text));
      const parts = {
        confidence: a.scoreConfidence ?? 1,
        share: skills.length > 1 ? WEIGHTS.multiSkillShare : 1,
        skipped: a.status === 'skipped' ? WEIGHTS.skipped : 1,
        repeat: repeat ? WEIGHTS.nearDuplicate : 1,
        // Phase 4: correlated with the main answer just before it
        dependent: kind === 'retry' ? WEIGHTS.retry : kind === 'followup' ? WEIGHTS.followUp : 1,
        reliability: reliability.reliability, // Phase 7: how far AI-scored evidence is trusted
      };
      const weight = parts.confidence * parts.share * parts.skipped * parts.repeat * parts.dependent * parts.reliability;
      const hinted = kind === 'retry' || (kind === 'followup' && q.followUp?.purpose === 'missing');
      const score = a.status === 'skipped' ? 0 : a.score ?? 0;

      for (const skill of skills) {
        if (!bySkill.has(skill)) bySkill.set(skill, { name: q.skills.find((n) => canonicalSkill(n) === skill) || skill, evidence: [] });
        const prev = lastSessionOfSkill.get(skill);
        const prevAnswer = lastAnswerOfSkill.get(skill);
        let learnBefore = false;
        if (kind !== 'main') {
          // retry / follow-up: asked straight after the main answer, before any feedback -> no learning
        } else if (prev && String(prev._id) !== String(s._id)) {
          learnBefore = !!prev.resultsViewedAt && time(prev.resultsViewedAt) < time(s.createdAt);
        } else if (prevAnswer && prevAnswer.feedbackShownAt && time(prevAnswer.feedbackShownAt) < askedAt) {
          learnBefore = ADAPTIVE.learnPerQuestion; // practice: feedback seen between the two answers
        }
        if (kind === 'main' && viewsBySkill.has(skill)) {
          const prevAt = prevAnswer ? time(prevAnswer.shownAt) ?? time(prev?.createdAt) : -Infinity;
          const step = lessonLearnStep(viewsBySkill.get(skill), { after: prevAt, before: askedAt });
          // `true` = the between-interview rate (0.10, drawn in the ranges): keep it if it is at least as large
          if (step > 0 && !(learnBefore === true && step <= 0.1)) learnBefore = Math.max(typeof learnBefore === 'number' ? learnBefore : 0, step);
        }
        bySkill.get(skill).evidence.push({
          answer: a._id,
          session: s._id,
          questionIndex: a.questionIndex,
          question: q.text,
          status: a.status,
          score,
          weight,
          weightParts: parts,
          domain: 'technical',
          cap: reliability.maxOddsFactor,
          learnBefore,
          level: q.difficulty,
          kind,
          hinted,
          at: a.shownAt || s.createdAt,
        });
        lastSessionOfSkill.set(skill, s);
        lastAnswerOfSkill.set(skill, a);
      }
      // practice feedback makes this question "seen" immediately (key points + model answer shown)
      if (a.feedbackShownAt) seen.push({ text: q.text, skills, seenAt: time(a.feedbackShownAt) });
    }
    // after this interview, its questions count as "seen" from the first moment the student saw
    // feedback: the results page (which lists the key points) or an opened model answer
    for (const a of sAnswers) {
      const q = s.questions.find((x) => x.index === a.questionIndex);
      const candidates = [time(s.resultsViewedAt), time(a.referenceShownAt), time(a.feedbackShownAt)].filter((t) => t != null);
      if (q && candidates.length) seen.push({ text: q.text, skills: (q.skills || []).map(canonicalSkill), seenAt: Math.min(...candidates) });
    }
  }
  return bySkill;
}

/**
 * Prior per skill from the MOST RECENT analysis that lists it (Module 2 match status).
 * @param analyses [{ createdAt, results: [{ jdSkill, canonical, status }] }]
 */
export function priorFor(skill, analyses) {
  const newestFirst = [...analyses].sort((a, b) => time(b.createdAt) - time(a.createdAt));
  for (const an of newestFirst) {
    const r = (an.results || []).find((x) => canonicalSkill(x.canonical || x.jdSkill) === skill);
    if (r) return { prior: PRIORS[r.status] ?? PRIORS.unknown, source: r.status, analysis: an._id, name: r.jdSkill };
  }
  return { prior: PRIORS.unknown, source: 'unknown' };
}
