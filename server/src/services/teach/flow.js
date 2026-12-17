// Phase 8: the teach-first decisions, as pure functions (unit-tested; the session code applies them).
// Rules approved 2026-12-17 (docs/plans/phase-8.md, "Approval decisions"):
//  - resume MISSING skill: no quick check; the lesson comes first, with "I already know this — check me"
//  - MATCHED / PARTIAL skill (or no analysis status): quick check first, with "I haven't learned this yet"
//  - skip the lesson only if the check scores >= 75 AND P >= 60 % (both)
//  - a skill with earlier unaided answers: no check; lesson if P < 40 %
//  - practice-only arm: no lessons and no re-teach; the same quick-check question for matched/partial skills
//  - simpler re-teach after a lesson: the next answer < 40, or two answers in a row < 60; once per session
import { TEACH } from '../../config/teach.js';
import { LEVELS } from '../../config/adaptive.js';

/**
 * What happens the first time a practice session reaches a skill.
 * @param arm 'teach_first' | 'practice_only'
 * @param status the skill's Module 2 status in the analysis: 'missing' | 'partial' | 'matched' | undefined
 * @param hasUnaidedAnswers the student already has unaided main answers on the skill (any session)
 * @param p current P(mastered)
 * @returns { action: 'lesson' | 'quick_check' | 'practice', offerCheck?: boolean, why: string }
 */
export function firstEncounter({ arm, status, hasUnaidedAnswers, p }) {
  if (hasUnaidedAnswers) {
    if (arm === 'teach_first' && p < TEACH.lessonBelowP) return { action: 'lesson', offerCheck: false, why: 'answered_low' };
    return { action: 'practice', why: 'answered' };
  }
  if (status === 'missing') {
    return arm === 'teach_first' ? { action: 'lesson', offerCheck: true, why: 'missing' } : { action: 'practice', why: 'missing_practice_only' };
  }
  return { action: 'quick_check', why: status || 'unknown' };
}

/** Does a quick-check answer skip the lesson? Both conditions must hold. */
export function quickCheckPassed({ score, pAfter }) {
  return score >= TEACH.quickCheck.skipScore && pAfter >= TEACH.quickCheck.skipP;
}

/**
 * After the quick check was scored (or the student chose "I haven't learned this yet").
 * @returns 'practice' | 'needs_lesson'
 */
export function afterQuickCheck({ arm, passed, notLearned = false }) {
  if (arm !== 'teach_first') return 'practice';
  if (notLearned) return 'needs_lesson';
  return passed ? 'practice' : 'needs_lesson';
}

/**
 * Simpler re-teach? scoresAfterLesson = scores of the unaided main answers on the skill since the lesson was
 * read, in order (quick checks and retries excluded).
 */
export function needsReteach({ arm, lessonShown, simplerShown, scoresAfterLesson }) {
  if (arm !== 'teach_first' || !lessonShown || simplerShown || !scoresAfterLesson.length) return false;
  const last = scoresAfterLesson.at(-1);
  if (last < TEACH.reteach.below) return true;
  const lastTwo = scoresAfterLesson.slice(-2);
  return lastTwo.length === 2 && lastTwo.every((s) => s < TEACH.reteach.twoBelow);
}

/** One level easier (after a re-teach); easy stays easy */
export const easierLevel = (level) => LEVELS[Math.max(0, LEVELS.indexOf(level) - 1)] || 'easy';

/**
 * Learning step from lessons before an answer: the largest step among the lessons the student READ (learn = true)
 * for this skill after the previous answer on it and before this one.
 * @param views [{ kind, shownAt, closedAt, learn }]
 * @returns 0 or the step (TEACH.learn.lesson / .simpler)
 */
export function lessonLearnStep(views, { after = -Infinity, before }) {
  let step = 0;
  for (const v of views) {
    if (!v.learn) continue;
    const t = new Date(v.closedAt || v.shownAt).getTime();
    if (t > after && t < before) step = Math.max(step, TEACH.learn[v.kind] || 0);
  }
  return step;
}
