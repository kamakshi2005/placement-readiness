// Phase 8: teach-first inside an adaptive PRACTICE session (assessment and fixed interviews never teach).
// The decisions are the pure rules in flow.js; this file keeps the per-skill state on the session
// (adaptive.teach) and the lesson waiting to be read (adaptive.pendingLesson).
//
// Per-skill stages:
//   quick_check      the check question was appended (checkIndex); decided once it is scored
//   check_requested  the student pressed "I already know this — check me" on a lesson: next question = the check
//   needs_lesson     check failed / "I haven't learned this yet": the lesson is shown before anything else
//   needs_simpler    low score(s) after the lesson: the simpler re-teach is shown before anything else
//   lesson_pending   a lesson is waiting for the student (pendingLesson)
//   practice         normal practice (forceNext = the next question is on this skill, right after a lesson)
//
// A lesson is shown at most once per skill per session as a first lesson (lessonShown), whatever triggered it.
// Mid-session drop (2026-12-18): a teach-first skill that STARTED the session at >= 40 % and falls below it gets the
// lesson once. Refresher (2026-12-18): a first-encounter lesson for a skill whose lesson the student has already
// seen (an earlier session or History) is offered ("Want a quick refresher?"), not forced; failed checks, "not
// learned yet", drops and re-teach stay forced.
import InterviewSession from '../../models/InterviewSession.js';
import LessonView from '../../models/LessonView.js';
import { TEACH } from '../../config/teach.js';
import { canonicalSkill } from '../skillNames.js';
import { firstEncounter, quickCheckPassed, afterQuickCheck, needsReteach, easierLevel } from './flow.js';
import { ensureLesson } from './lessonWriter.js';
import { armsFor } from './study.js';

export const teachActive = (session) => TEACH.enabled && session.mode === 'adaptive' && session.adaptive?.goal === 'practice';

/** In-memory copy of the session's teach state; save() writes it back (with optional extra $set fields) */
export function createTeach(session) {
  const states = new Map((session.adaptive?.teach || []).map((s) => [s.skill, { ...s }]));
  return {
    states,
    get: (k) => states.get(k),
    set: (k, patch) => states.set(k, { ...(states.get(k) || { skill: k }), ...patch }),
    async save(extra = {}) {
      await InterviewSession.updateOne({ _id: session._id }, { $set: { 'adaptive.teach': [...states.values()], ...extra } });
    },
  };
}

/** The skill's Module 2 status in the session's analysis (missing / partial / matched), if any */
export function statusIn(session, analyses, skill) {
  const an = analyses.find((a) => String(a._id) === String(session.analysis));
  return (an?.results || []).find((r) => canonicalSkill(r.canonical || r.jdSkill) === skill)?.status;
}

const pending = (st, kind, lesson, offerCheck = false, extra = {}) => ({
  'adaptive.pendingLesson': { skill: st.skill, name: st.name, kind, offerCheck, lesson: lesson._id, offeredAt: new Date(), ...extra },
});

/** Has this student seen the skill's lesson before (outside this session)? */
export async function seenLessonBefore(session, skill) {
  return !!(await LessonView.exists({ user: session.user, skill, kind: 'lesson', session: { $ne: session._id } }));
}

/**
 * Before choosing the next question: decide scored quick checks, spot re-teach needs, and show a waiting lesson.
 * @param answersByIndex Map questionIndex -> { score, notLearned, scored }
 * @returns { lessonPending: true } | { forced: { skill, level?, purpose? } } | {}
 */
export async function teachStep({ session, teach, pOf, answersByIndex, allowWrite }) {
  for (const st of teach.states.values()) {
    if (st.stage !== 'quick_check' || st.checkIndex == null) continue;
    const a = answersByIndex.get(st.checkIndex);
    if (!a?.scored) continue;
    const notLearned = !!a.notLearned;
    const pAfter = pOf(st.skill);
    const passed = !notLearned && quickCheckPassed({ score: a.score ?? 0, pAfter });
    teach.set(st.skill, { stage: afterQuickCheck({ arm: st.arm, passed, notLearned }), outcome: notLearned ? 'not_learned' : passed ? 'passed' : 'failed', checkScore: a.score, checkP: pAfter });
  }

  for (const st of teach.states.values()) {
    if (st.stage !== 'practice' || !st.lessonReadAt || st.simplerShown) continue;
    const after = new Date(st.lessonReadAt).getTime();
    const scores = session.questions
      .filter((q) => q.canonicalSkills?.[0] === st.skill && (q.kind || 'main') === 'main' && q.purpose !== 'quick_check' && q.shownAt && new Date(q.shownAt).getTime() > after)
      .map((q) => answersByIndex.get(q.index))
      .filter((a) => a?.scored && !a.notLearned)
      .map((a) => a.score ?? 0);
    if (needsReteach({ arm: st.arm, lessonShown: true, simplerShown: false, scoresAfterLesson: scores })) teach.set(st.skill, { stage: 'needs_simpler' });
  }

  // mid-session drop below 40 %: the lesson once (only for skills that started at or above 40 %)
  for (const st of teach.states.values()) {
    if (st.stage !== 'practice' || st.arm !== 'teach_first' || st.lessonShown || st.noLesson) continue;
    if (!(st.pStart >= TEACH.lessonBelowP) || !(pOf(st.skill) < TEACH.lessonBelowP)) continue;
    teach.set(st.skill, { stage: 'needs_lesson', dropLesson: true });
  }

  for (const st of teach.states.values()) {
    if (!['needs_lesson', 'needs_simpler'].includes(st.stage)) continue;
    const lesson = await ensureLesson({ skill: st.skill, name: st.name }, { allowWrite });
    if (!lesson) {
      teach.set(st.skill, { stage: 'practice', noLesson: true });
      continue;
    }
    const kind = st.stage === 'needs_simpler' ? 'simpler' : 'lesson';
    teach.set(st.skill, { stage: 'lesson_pending', ...(kind === 'lesson' ? { lessonShown: true } : {}) });
    await teach.save(pending(teach.get(st.skill), kind, lesson, false, st.dropLesson && kind === 'lesson' ? { reason: 'drop' } : {}));
    return { lessonPending: true };
  }

  for (const st of teach.states.values()) {
    if (st.stage === 'check_requested') {
      teach.set(st.skill, { stage: 'quick_check', checkMe: true });
      return { forced: { skill: st.skill, level: TEACH.quickCheck.level, purpose: 'quick_check' } };
    }
  }
  for (const st of teach.states.values()) {
    if (st.forceNext) {
      teach.set(st.skill, { forceNext: false });
      return { forced: { skill: st.skill } };
    }
  }
  return {};
}

/**
 * The selection picked a skill: on the first encounter in this session decide check / lesson / practice; later,
 * apply a level drop after a re-teach.
 * @returns { lessonPending: true } | { level?, purpose? }
 */
export async function gateForPick({ pick, teach, session, analyses, pOf, allowWrite }) {
  const k = pick.skill;
  const st = teach.get(k);
  if (!st) {
    const arm = (await armsFor({ _id: session.user, isDemo: !!session.adaptive?.noWrite }, [k])).get(k);
    const status = statusIn(session, analyses, k);
    const enc = firstEncounter({ arm, status, hasUnaidedAnswers: (pOf.unaided?.(k) || 0) > 0, p: pick.p });
    teach.set(k, { skill: k, name: pick.name, arm, status: status || null, first: enc.why, pStart: pick.p ?? pOf(k) });
    if (enc.action === 'lesson') {
      const lesson = await ensureLesson({ skill: k, name: pick.name }, { allowWrite });
      if (lesson) {
        const refresher = await seenLessonBefore(session, k);
        teach.set(k, { stage: 'lesson_pending', lessonShown: true });
        await teach.save(pending(teach.get(k), 'lesson', lesson, enc.offerCheck, refresher ? { refresher: true } : {}));
        return { lessonPending: true };
      }
      teach.set(k, { stage: 'practice', noLesson: true });
      return {};
    }
    if (enc.action === 'quick_check') {
      teach.set(k, { stage: 'quick_check' });
      return { level: TEACH.quickCheck.level, purpose: 'quick_check' };
    }
    teach.set(k, { stage: 'practice' });
    return {};
  }
  if (st.stage === 'practice' && st.dropLevel) {
    // after the simpler re-teach: one level below the last question on the skill (never above the selection's own
    // choice), and NEVER harder: if no item is left at that level or below, another skill is asked this turn.
    // The marker stays until such a question was asked (cleared by the caller).
    const ORDER = ['easy', 'medium', 'hard'];
    const last = [...session.questions].reverse().find((q) => q.canonicalSkills?.[0] === k)?.difficulty || pick.level;
    const lower = easierLevel(last);
    return { level: ORDER.indexOf(lower) <= ORDER.indexOf(pick.level) ? lower : pick.level, capLevel: true };
  }
  return {};
}

/** Reason shown for a quick-check question (no mention of lessons in the practice-only arm) */
export function quickCheckReason(st, name) {
  if (st?.checkMe) return `Quick check on ${name}: answer well and you go straight to practice.`;
  return st?.arm === 'teach_first'
    ? `Quick check on ${name}: if your answer shows you already know it, you go straight to practice.`
    : `A first question to see where you stand on ${name}.`;
}

/**
 * The student finished reading a waiting lesson: 'continue' (read it, go on) or 'check_me' (lesson-first skills:
 * "I already know this — check me"). Records the LessonView (learn = continue) and updates the state.
 */
export async function closeLesson(session, action) {
  const pl = session.adaptive?.pendingLesson;
  if (!pl) return null;
  if (action === 'check_me' && !pl.offerCheck) action = 'continue';
  if (action === 'skip' && !pl.refresher) action = 'continue'; // only a refresher can be skipped
  const now = new Date();
  const teach = createTeach(session);
  const lesson = await (await import('../../models/Lesson.js')).default.findById(pl.lesson).select('version').lean();
  await LessonView.create({
    user: session.user,
    session: session._id,
    skill: pl.skill,
    lesson: pl.lesson,
    lessonVersion: lesson?.version,
    kind: pl.kind,
    shownAt: pl.offeredAt || now,
    closedAt: now,
    action,
    learn: action === 'continue',
  });
  if (action === 'check_me' || (action === 'skip' && pl.offerCheck)) teach.set(pl.skill, { stage: 'check_requested' });
  else if (action === 'skip') teach.set(pl.skill, { stage: 'practice', forceNext: true });
  else if (pl.kind === 'simpler') teach.set(pl.skill, { stage: 'practice', simplerShown: true, dropLevel: true, forceNext: true });
  else teach.set(pl.skill, { stage: 'practice', lessonReadAt: now, forceNext: true });
  await InterviewSession.updateOne(
    { _id: session._id, 'adaptive.pendingLesson': { $exists: true } },
    { $set: { 'adaptive.teach': [...teach.states.values()] }, $unset: { 'adaptive.pendingLesson': 1 } }
  );
  return { action };
}
