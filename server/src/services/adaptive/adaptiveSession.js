// Phase 3 — adaptive sessions: start, choose + append the next question, and advance after each
// answer (score now, update mastery, pick the next question or end).
import InterviewSession from '../../models/InterviewSession.js';
import Analysis from '../../models/Analysis.js';
import Answer from '../../models/Answer.js';
import SkillMastery from '../../models/SkillMastery.js';
import { recomputeMastery, duplicateChecker } from '../mastery/masteryService.js';
import { priorFor } from '../mastery/evidence.js';
import { canonicalSkill } from '../skillNames.js';
import { evaluateAnswer } from '../scoring/evaluateSession.js';
import { selectNext, needsStudyFirst, explainPick } from './selection.js';
import { pickItem, addItemsForSkills, recordItemAnswer, writeItems, checkItems } from './itemBank.js';
import Item from '../../models/Item.js';
import AnswerEvaluation from '../../models/AnswerEvaluation.js';
import { probeAllowed, writeProbe, followUpQuestion } from '../followups/probe.js';
import { ensureHints, chooseHint } from '../followups/hints.js';
import { RETRY } from '../../config/followups.js';
import { MASTERED_AT, CONFIRM } from '../../config/mastery.js';
import { teachActive, createTeach, teachStep, gateForPick, quickCheckReason } from '../teach/sessionTeach.js';

/** The student has used every active item of this (skill, level): write + check fresh ones for all levels */
async function writeFreshItem(pick) {
  const rejected = await Item.find({ skill: pick.skill, active: false }).sort({ createdAt: -1 }).limit(6).select('text level quality.notes').lean();
  const written = await writeItems([{ skill: pick.skill, name: pick.name, avoid: rejected.map((r) => `[${r.level}] ${r.text} — ${r.quality?.notes || 'rejected'}`) }]);
  if (written.length) await Item.insertMany(await checkItems(written));
}
import { ADAPTIVE, LEVELS, BANK } from '../../config/adaptive.js';
import { advanceHr, resolveHrRetry } from '../hr/session.js';
import { modelInfo } from '../llm.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });

/** Current P(mastered) per canonical skill for a user (recomputed), falling back to the prior */
async function masteryMap(userId, analyses) {
  await recomputeMastery(userId);
  const docs = await SkillMastery.find({ user: userId }).select('skill p confirmed unaidedAnswers').lean();
  const map = new Map(docs.map((d) => [d.skill, d]));
  const pOf = (skill) => (map.has(skill) ? map.get(skill).p : priorFor(skill, analyses).prior);
  // declared mastered (confirmation rule, decision.js); a skill without a snapshot is never confirmed
  pOf.confirmed = (skill) => !!map.get(skill)?.confirmed;
  pOf.unaided = (skill) => map.get(skill)?.unaidedAnswers || 0; // Phase 8: earlier unaided answers -> no quick check
  return pOf;
}

/** Texts of questions whose answers this user has SEEN (results, model answer, practice feedback) */
async function seenQuestions(userId) {
  const sessions = await InterviewSession.find({ user: userId }).select('resultsViewedAt questions.index questions.text questions.skills').lean();
  const answers = await Answer.find({ user: userId }).select('session questionIndex referenceShownAt feedbackShownAt').lean();
  const seen = [];
  for (const s of sessions) {
    for (const q of s.questions) {
      const a = answers.find((x) => String(x.session) === String(s._id) && x.questionIndex === q.index);
      if (s.resultsViewedAt || a?.referenceShownAt || a?.feedbackShownAt) seen.push({ text: q.text, skills: (q.skills || []).map(canonicalSkill) });
    }
  }
  return seen;
}

/**
 * Target skills for a new session: the JD's REQUIRED skills not yet mastered; if all are mastered,
 * the nice-to-have ones not yet mastered. Practice: "mastered" = confirmed, so likely-mastered skills get their
 * confirming question; assessment (decoupled confirmation): skills at ≥ 95 % are already measured.
 */
function chooseTargets(analysis, pOf, goal = 'practice') {
  const all = (analysis.results || []).map((r) => ({
    skill: canonicalSkill(r.canonical || r.jdSkill),
    name: r.jdSkill,
    importance: r.importance,
  }));
  const unique = [...new Map(all.map((t) => [t.skill, t])).values()].map((t) => ({ ...t, pStart: pOf(t.skill) }));
  const measured = (t) => goal === 'assess' && !CONFIRM.inAssessment && t.pStart >= MASTERED_AT;
  const open = (imp) => unique.filter((t) => t.importance === imp && !pOf.confirmed(t.skill) && !measured(t));
  return open('required').length ? open('required') : open('nice_to_have');
}

/**
 * Choose the next question and append it to the session, or end the session.
 * @returns { appended: question } | { ended: reason }
 */
export async function appendNext(sessionId, analyses) {
  const session = await InterviewSession.findById(sessionId).lean();
  const ad = session.adaptive;
  const pOf = await masteryMap(session.user, analyses);
  const answers = await Answer.find({ session: sessionId, evaluation: { $exists: true } }).select('questionIndex score notLearned').lean();
  const answeredIdx = new Set(answers.map((a) => a.questionIndex));

  // per-skill state in this session
  const asked = new Map();
  const answeredCount = new Map();
  for (const q of session.questions) {
    const k = q.canonicalSkills[0];
    asked.set(k, (asked.get(k) || 0) + 1); // follow-ups and retries count towards the per-skill cap
    // "study first" counts main questions only: a retry is the same question, not a new attempt at the skill
    if (answeredIdx.has(q.index) && (q.kind || 'main') === 'main') answeredCount.set(k, (answeredCount.get(k) || 0) + 1);
  }
  const stopped = [...(ad.stopped || [])];
  for (const t of ad.targets) {
    if (stopped.some((x) => x.skill === t.skill)) continue;
    if (ad.goal === 'practice' && needsStudyFirst(answeredCount.get(t.skill) || 0, pOf(t.skill))) {
      stopped.push({
        skill: t.skill,
        name: t.name,
        reason: `Still below ${Math.round(ADAPTIVE.studyNudge.below * 100)} % after ${answeredCount.get(t.skill)} answers: study the key points and model answers for ${t.name} first, then come back.`,
      });
    }
  }
  if (stopped.length !== (ad.stopped || []).length) await InterviewSession.updateOne({ _id: sessionId }, { $set: { 'adaptive.stopped': stopped } });

  if (session.questions.length >= ad.maxQuestions) return { ended: `Reached the session limit of ${ad.maxQuestions} questions.` };

  const lastSkill = session.questions.at(-1)?.canonicalSkills?.[0];
  const seen = await seenQuestions(session.user);
  const isNearDup = await duplicateChecker([...seen.map((x) => x.text)]);
  const usedItems = session.questions.map((q) => q.itemId).filter(Boolean);

  const stoppedNow = new Set(stopped.map((x) => x.skill));
  let candidates = ad.targets.map((t) => ({
    ...t,
    p: pOf(t.skill),
    askedThisSession: asked.get(t.skill) || 0,
    stopped: stoppedNow.has(t.skill),
    confirmed: pOf.confirmed(t.skill),
  }));

  // Phase 8 (practice): teach-first. Decide scored quick checks, show a waiting lesson / re-teach, or force the
  // next question onto a skill (the check after "check me", practice right after a lesson)
  const teaching = teachActive(session);
  const teach = teaching ? createTeach(session) : null;
  const allowWrite = !ad.noWrite;
  let forced = null;
  if (teaching) {
    const answersByIndex = new Map(answers.map((a) => [a.questionIndex, { score: a.score, notLearned: a.notLearned, scored: true }]));
    const t = await teachStep({ session, teach, pOf, answersByIndex, allowWrite });
    if (t.lessonPending) return { lessonPending: true };
    forced = t.forced || null;
  }

  // try the selection; if no item can be found for a skill even after writing new ones, drop it
  for (let attempt = 0; attempt < ad.targets.length; attempt++) {
    let pick = null;
    let gate = {};
    if (forced) {
      const c = candidates.find((x) => x.skill === forced.skill && !x.stopped && x.askedThisSession < ADAPTIVE.maxPerSkill);
      pick = c ? selectNext({ goal: ad.goal, skills: [c], lastSkill: null }) : null;
      if (pick) gate = { level: forced.level, purpose: forced.purpose };
      forced = null; // only once; if it cannot be asked, the normal selection takes over
    }
    if (!pick) pick = selectNext({ goal: ad.goal, skills: candidates, lastSkill });
    if (!pick) break;
    if (teaching && !gate.purpose) {
      const g = await gateForPick({ pick, teach, session, analyses, pOf, allowWrite });
      if (g.lessonPending) return { lessonPending: true };
      gate = { ...gate, ...g };
    }
    if (gate.level) pick = { ...pick, level: gate.level };
    const seenForSkill = (text) => seen.some((x) => x.skills.includes(pick.skill) && isNearDup(text, x.text));
    // Phase 8: after a re-teach only the easier level or below (from the chosen level downwards)
    const tryLevels = gate.capLevel
      ? LEVELS.slice(0, LEVELS.indexOf(pick.level) + 1).reverse()
      : [pick.level, ...LEVELS.filter((l) => l !== pick.level)];
    let item = null;
    let level = pick.level;
    for (const pass of [0, 1]) {
      for (const l of tryLevels) {
        item = await pickItem({ userId: session.user, skill: pick.skill, level: l, excludeIds: usedItems, isSeenDuplicate: seenForSkill });
        if (item) {
          level = l;
          break;
        }
      }
      if (item || pass === 1 || ad.noWrite) break; // demo sessions use the existing bank only
      // nothing in the bank: write a batch for this skill + the next most likely skills
      // the other skills most likely to be asked next (same priority as practice: required, weakest)
      const imp = (c) => ADAPTIVE.importance[c.importance] ?? 1;
      const others = candidates
        .filter((c) => c.skill !== pick.skill && !c.stopped && !c.confirmed)
        .sort((x, y) => imp(y) - imp(x) || x.p - y.p)
        .slice(0, BANK.skillsPerBatch - 1);
      // the picked skill needs a NEW item at its level even if other active items exist (already answered)
      await addItemsForSkills([pick, ...others].map((c) => ({ skill: c.skill, name: c.name })));
      if (!(await pickItem({ userId: session.user, skill: pick.skill, level: pick.level, excludeIds: usedItems, isSeenDuplicate: seenForSkill }))) {
        await writeFreshItem(pick, usedItems);
      }
    }
    if (!item) {
      candidates = candidates.map((c) => (c.skill === pick.skill ? { ...c, stopped: true } : c));
      continue;
    }

    const explained = (({ reason, details, infoGain, predictedSuccess }) => ({ reason, details, infoGain, predictedSuccess }))(explainPick(pick, level));
    if (gate.purpose === 'quick_check') explained.reason = quickCheckReason(teach.get(pick.skill), pick.name);
    const question = {
      index: session.questions.length,
      ...(gate.purpose && { purpose: gate.purpose }),
      category: 'technical',
      skills: [pick.name],
      canonicalSkills: [pick.skill],
      skillSource: 'adaptive',
      difficulty: level,
      timeLimitSec: ADAPTIVE.timeLimitSec,
      text: item.text,
      reference: item.reference,
      itemId: item._id,
      selection: {
        goal: ad.goal,
        // text and numbers for the level ACTUALLY used (Phase 7, B3)
        ...explained,
        pBefore: pick.p,
      },
    };
    // $push: never rewrite the questions array (it is loaded without reference answers)
    await InterviewSession.updateOne({ _id: sessionId, 'questions.index': { $ne: question.index } }, { $push: { questions: question } });
    if (teaching) {
      if (gate.purpose === 'quick_check') teach.set(pick.skill, { checkIndex: question.index });
      if (gate.capLevel) teach.set(pick.skill, { dropLevel: false });
      await teach.save();
    }
    return { appended: question };
  }
  if (teaching) await teach.save();
  const allMastered = candidates.every((c) => c.confirmed);
  const allMeasured = ad.goal === 'assess' && !CONFIRM.inAssessment && candidates.every((c) => c.confirmed || c.p >= MASTERED_AT);
  return {
    ended: allMastered
      ? 'All target skills are mastered.'
      : allMeasured
        ? 'All target skills are likely mastered (≥ 95 %). Each needs one confirming question, asked at the start of your next practice session, before it counts as mastered.'
        : 'No more useful questions for the remaining skills in this session.',
  };
}

/** Start an adaptive session for an analysis. */
export async function startAdaptive({ user, analysis, analyses, goal, attemptNumber, noWrite = false }) {
  const pOf = await masteryMap(user._id, analyses);
  const targets = chooseTargets(analysis, pOf, goal);
  if (!targets.length) {
    throw httpError(
      409,
      goal === 'assess'
        ? 'All skills from this job description are already mastered or likely mastered. Start a practice session to confirm the likely-mastered ones.'
        : 'All skills from this job description are already mastered.'
    );
  }

  const session = await InterviewSession.create({
    user: user._id,
    analysis: analysis._id,
    phase: 'practice', // legacy field from the dropped study; adaptive sessions are never "baseline"
    mode: 'adaptive',
    preset: 'adaptive',
    attemptNumber,
    questions: [],
    adaptive: { goal, maxQuestions: ADAPTIVE.maxQuestions, targets, stopped: [], ...(noWrite && { noWrite: true }) },
    scoring: { status: 'running', total: 0, done: 0, startedAt: new Date() }, // scored answer by answer
    config: { genModel: modelInfo('questions').genModel, promptVersion: `${BANK.promptVersion}/${BANK.rubricVersion}` },
  });
  // Phase 6: the first question is chosen (and, if the bank is empty, written) by the adaptive_step job
  return session;
}

/**
 * Phase 6 job handler (adaptive_step): score the answer just given, update mastery and append the next question
 * (or end), or, with `decline`, show the feedback of a declined retry offer and move on. The result is stored on
 * the session (adaptive.lastResult) for the client's next /current poll.
 */
export async function runAdaptiveStep(sessionId) {
  const session = await InterviewSession.findById(sessionId).select('status mode user currentIndex adaptive.domain adaptive.pendingRetry adaptive.pendingLesson questions.index').lean();
  if (!session || session.status !== 'in_progress' || session.mode !== 'adaptive') return { skipped: 'not in progress' };
  // only act when the session is waiting for a step (a late duplicate job must not append a 2nd question)
  if (session.currentIndex < session.questions.length) return { skipped: 'a question is already waiting' };
  if (session.adaptive?.pendingLesson) return { skipped: 'a lesson is waiting for the student' }; // Phase 8
  // the decision comes from the session itself, not the job payload: a declined retry offer -> feedback + next
  const decline = !!session.adaptive?.pendingRetry?.declinedAt;
  const hr = session.adaptive?.domain === 'hr'; // Phase 9: HR practice (services/hr/session.js)
  const analyses = await Analysis.find({ user: session.user }).select('createdAt results.jdSkill results.canonical results.status').lean();
  let r;
  if (decline) r = hr ? await resolveHrRetry(sessionId, false) : await resolveRetry(sessionId, false, analyses);
  else {
    if (session.adaptive?.pendingRetry) return { skipped: 'retry offer pending' };
    r = hr ? await advanceHrOnce(sessionId) : await advanceAdaptive(sessionId, analyses);
  }
  if (!r) return { skipped: 'nothing to do' };
  const lastResult = {
    at: new Date(),
    retryOffered: !!r.retryOffered,
    ...(r.feedbackFirst && { feedbackFirst: true }), // Phase 9 (HR): feedback shown with "Try again using the feedback"
    ended: r.ended || null,
    masteryChange: r.masteryChange || [],
    cards: (r.cards || []).map((c) => ({ questionIndex: c.answer.questionIndex })),
  };
  await InterviewSession.updateOne({ _id: sessionId }, { $set: { 'adaptive.lastResult': lastResult } });
  return { ended: lastResult.ended, retryOffered: lastResult.retryOffered };
}

/** Feedback card data (answer + evaluation) for a stored lastResult card */
export async function cardFor(sessionId, questionIndex) {
  return answerWithEvaluation(sessionId, questionIndex);
}

const advancing = new Map(); // sessionId -> promise (one advance at a time per session)

/** Phase 9: HR step, one at a time per session; a session without an answer to score gets its first question */
function advanceHrOnce(sessionId) {
  const key = `hr:${sessionId}`;
  if (!advancing.has(key)) advancing.set(key, advanceHr(sessionId).finally(() => advancing.delete(key)));
  return advancing.get(key);
}

/**
 * After the current question was answered: score it NOW, update item stats + mastery, then append
 * the next question or end the session. Returns what the client needs to show.
 */
export function advanceAdaptive(sessionId, analyses) {
  const key = String(sessionId);
  if (!advancing.has(key)) {
    advancing.set(
      key,
      doAdvance(sessionId, analyses).finally(() => advancing.delete(key))
    );
  }
  return advancing.get(key);
}

async function doAdvance(sessionId, analyses) {
  const session = await InterviewSession.findById(sessionId).select('+questions.reference').lean();
  const unscored = await Answer.find({ session: sessionId, evaluation: { $exists: false } }).sort({ questionIndex: 1 });
  const before = await storedMastery(session);

  let last = null; // { answer, evaluation, question } of the last answer scored now
  for (const a of unscored) {
    const q = session.questions[a.questionIndex];
    const evaluation = await evaluateAnswer(a, q);
    last = { answer: a, evaluation, question: q };
    // item statistics: unaided main answers only (a hinted retry would make the item look easier)
    if (q.itemId && (q.kind || 'main') === 'main' && a.status !== 'not_reached') await recordItemAnswer(q.itemId, evaluation.score);
    await Answer.updateOne({ _id: a._id }, { $set: { itemId: q.itemId } });
  }
  await InterviewSession.updateOne(
    { _id: sessionId },
    { $set: { 'scoring.done': await Answer.countDocuments({ session: sessionId, evaluation: { $exists: true } }), 'scoring.total': session.questions.length } }
  );

  // Phase 4, practice: a weak first attempt may get ONE hint + a second attempt (no feedback yet: the key
  // points would give the second attempt away)
  if (last && session.adaptive.goal === 'practice' && !last.answer.notLearned) {
    const offer = await retryOffer(session, last);
    if (offer) {
      await InterviewSession.updateOne({ _id: sessionId }, { $set: { 'adaptive.pendingRetry': { ...offer, offeredAt: new Date() } } });
      return { retryOffered: true, cards: [], masteryChange: [], ended: null };
    }
  }

  // Phase 4, assessment: maybe a probing follow-up on what the student just wrote (time-boxed)
  if (last && session.adaptive.goal === 'assess') {
    const allowed = probeAllowed({ question: last.question, answer: last.answer, questions: session.questions, adaptive: true });
    if (allowed.ok) {
      const evaluation = last.evaluation.toObject ? last.evaluation.toObject() : last.evaluation;
      const r = await writeProbe({ question: last.question, answer: last.answer.text, evaluation });
      const log = { parentIndex: last.question.index, asked: !!r.followUp, reason: r.skipped, rejected: r.rejected, ms: r.followUp?.ms ?? r.ms, at: new Date() };
      if (r.followUp) {
        const fq = {
          ...followUpQuestion(last.question, r.followUp, session.questions.length),
          // neutral live reason: the purpose ("an area you did not cover") would give feedback mid-assessment
          selection: { goal: 'assess', reason: 'A follow-up on what you wrote in your previous answer.' },
        };
        await InterviewSession.updateOne({ _id: sessionId, 'questions.index': { $ne: fq.index } }, { $push: { questions: fq, followUpLog: log } });
        await recomputeMastery(session.user);
        return finishStep(session, [], before, analyses, { appended: fq });
      }
      await InterviewSession.updateOne({ _id: sessionId }, { $push: { followUpLog: log } });
    }
  }

  // feedback cards: a retry is shown together with its first attempt
  const cards = [];
  if (last && !last.answer.notLearned) {
    if (last.question.kind === 'retry') cards.push(await answerWithEvaluation(sessionId, last.question.parentIndex));
    cards.push({ answer: last.answer, evaluation: last.evaluation });
  }
  return finishStep(session, cards, before, analyses);
}

/** Stored mastery per target skill (before this step) */
async function storedMastery(session) {
  const before = new Map(session.adaptive.targets.map((t) => [t.skill, null]));
  const docs = await SkillMastery.find({ user: session.user, skill: { $in: [...before.keys()] } }).select('skill p').lean();
  docs.forEach((d) => before.set(d.skill, d.p));
  return before;
}

async function answerWithEvaluation(sessionId, questionIndex) {
  const answer = await Answer.findOne({ session: sessionId, questionIndex });
  const evaluation = answer?.evaluation ? await AnswerEvaluation.findById(answer.evaluation).select('-runs.raw').lean() : null;
  return { answer, evaluation };
}

/**
 * Practice: should this scored answer get a hint + second attempt? (Phase 4 defaults)
 * Only a MAIN bank question on a skill that was < 50 % before the answer, scored < 60, with text, while the
 * session and skill limits leave room (the retry counts towards them), and only if a checked hint exists for
 * a key point the answer missed (older items get their hints back-filled first, time-boxed).
 */
export function retryEligible({ question, answer, evaluation, questions, maxQuestions }) {
  if ((question.kind || 'main') !== 'main' || !question.itemId) return false;
  if (question.purpose === 'quick_check') return false; // Phase 8: a failed check leads to the lesson instead
  if (!['answered', 'timed_out'].includes(answer.status) || !(answer.text || '').trim()) return false;
  if (!(evaluation.score < RETRY.belowScore)) return false;
  if (!(question.selection?.pBefore < RETRY.belowP)) return false;
  if (questions.length >= maxQuestions) return false;
  const skill = question.canonicalSkills?.[0];
  return questions.filter((q) => q.canonicalSkills?.[0] === skill).length < ADAPTIVE.maxPerSkill;
}

async function retryOffer(session, last) {
  if (!retryEligible({ ...last, questions: session.questions, maxQuestions: session.adaptive.maxQuestions })) return null;
  let keyPoints;
  try {
    keyPoints = await ensureHints(last.question.itemId, { deadlineMs: RETRY.deadlineMs });
  } catch (e) {
    console.warn('[retry] hints unavailable:', e.message);
    return null;
  }
  const hint = chooseHint(keyPoints, last.evaluation.keyPoints);
  if (!hint) return null;
  return { parentIndex: last.question.index, keyPointId: hint.keyPointId, hint: hint.text, hintSource: 'item' };
}

/**
 * Practice: the student answered the retry offer.
 * accept -> append the retry question (same question, same key points, the hint; counts towards the limits)
 *           and return null (the caller serves it);
 * decline -> feedback for the first attempt now, then the next question; returns the step result.
 */
export async function resolveRetry(sessionId, accept, analyses) {
  const session = await InterviewSession.findById(sessionId).select('+questions.reference').lean();
  const pr = session.adaptive?.pendingRetry;
  if (!pr) return null;
  if (accept) {
    const parent = session.questions[pr.parentIndex];
    const retry = {
      index: session.questions.length,
      kind: 'retry',
      parentIndex: parent.index,
      category: parent.category,
      skills: parent.skills,
      canonicalSkills: parent.canonicalSkills,
      skillSource: parent.skillSource,
      difficulty: parent.difficulty,
      timeLimitSec: RETRY.timeLimitSec,
      text: parent.text,
      reference: parent.reference,
      itemId: parent.itemId,
      hint: { keyPointId: pr.keyPointId, text: pr.hint, source: pr.hintSource },
      selection: {
        goal: 'practice',
        reason: 'Second attempt at the same question, with a hint. Your first answer is shown below: improve or rewrite it. A hinted answer counts as weaker evidence of mastery than an unaided one.',
        pBefore: parent.selection?.pBefore,
      },
    };
    await InterviewSession.updateOne(
      { _id: sessionId, 'adaptive.pendingRetry': { $exists: true }, 'questions.index': { $ne: retry.index } },
      { $push: { questions: retry }, $unset: { 'adaptive.pendingRetry': 1 } }
    );
    return null;
  }
  await InterviewSession.updateOne({ _id: sessionId }, { $unset: { 'adaptive.pendingRetry': 1 } });
  const before = await storedMastery(session);
  return finishStep(session, [await answerWithEvaluation(sessionId, pr.parentIndex)], before, analyses);
}

/**
 * Show feedback (practice), append the next question (unless one was just appended) or end the session,
 * and report the mastery change.
 */
async function finishStep(session, cards, before, analyses, { appended } = {}) {
  const sessionId = session._id;
  // practice: feedback is shown NOW (this is what makes the questions "seen" and allows learning)
  if (session.adaptive.goal === 'practice' && cards.length) {
    await Answer.updateMany({ _id: { $in: cards.map((c) => c.answer._id) }, feedbackShownAt: { $exists: false } }, { $set: { feedbackShownAt: new Date() } });
  }
  const next = appended ? { appended } : await appendNext(sessionId, analyses);

  // mastery after (appendNext recomputed it). For the skill just answered: "before" = P right before this
  // answer (for a retry: before its FIRST attempt), i.e. AFTER the learning step from feedback seen since the
  // last answer; "beforeLearning" = the stored value before that step ("7 % after learning → 3 %").
  const post = await SkillMastery.find({ user: session.user, skill: { $in: [...before.keys()] } }).select('skill p range evidence').lean();
  const after = new Map(post.map((d) => [d.skill, d.p]));
  const rangeAfter = new Map(post.map((d) => [d.skill, d.range]));
  const firstCard = cards[0]?.answer;
  const stepOf = new Map();
  for (const d of post) {
    const step = firstCard && d.evidence.find((e) => String(e.answer) === String(firstCard._id));
    if (step) stepOf.set(d.skill, step);
  }
  const masteryChange = session.adaptive.targets.map((t) => {
    const stored = before.get(t.skill) ?? t.pStart;
    const step = stepOf.get(t.skill);
    return {
      skill: t.skill,
      name: t.name,
      before: step ? step.pBefore : stored,
      beforeLearning: step && step.learnBefore ? stored : undefined,
      after: after.get(t.skill) ?? t.pStart,
      range: rangeAfter.get(t.skill), // Phase 7: every mastery % is shown with its range
    };
  });

  if (next.ended) {
    await InterviewSession.updateOne(
      { _id: sessionId, status: 'in_progress' },
      { $set: { status: 'completed', completedAt: new Date(), 'adaptive.endReason': next.ended, 'scoring.status': 'done', 'scoring.finishedAt': new Date() } }
    );
  }
  return { cards, masteryChange, ended: next.ended || null };
}
