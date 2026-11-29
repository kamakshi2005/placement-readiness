// Phase 3 — adaptive sessions: start, choose + append the next question, and advance after each
// answer (score now, update mastery, pick the next question or end).
import InterviewSession from '../../models/InterviewSession.js';
import Answer from '../../models/Answer.js';
import SkillMastery from '../../models/SkillMastery.js';
import { recomputeMastery, duplicateChecker } from '../mastery/masteryService.js';
import { priorFor } from '../mastery/evidence.js';
import { canonicalSkill } from '../skillNames.js';
import { evaluateAnswer } from '../scoring/evaluateSession.js';
import { selectNext, needsStudyFirst } from './selection.js';
import { pickItem, addItemsForSkills, recordItemAnswer, writeItems, checkItems } from './itemBank.js';
import Item from '../../models/Item.js';

/** The student has used every active item of this (skill, level): write + check fresh ones for all levels */
async function writeFreshItem(pick) {
  const rejected = await Item.find({ skill: pick.skill, active: false }).sort({ createdAt: -1 }).limit(6).select('text level quality.notes').lean();
  const written = await writeItems([{ skill: pick.skill, name: pick.name, avoid: rejected.map((r) => `[${r.level}] ${r.text} — ${r.quality?.notes || 'rejected'}`) }]);
  if (written.length) await Item.insertMany(await checkItems(written));
}
import { ADAPTIVE, LEVELS, BANK } from '../../config/adaptive.js';
import { MASTERED_AT } from '../../config/mastery.js';
import { modelInfo } from '../llm.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });

/** Current P(mastered) per canonical skill for a user (recomputed), falling back to the prior */
async function masteryMap(userId, analyses) {
  await recomputeMastery(userId);
  const docs = await SkillMastery.find({ user: userId }).select('skill p').lean();
  const map = new Map(docs.map((d) => [d.skill, d.p]));
  return (skill) => (map.has(skill) ? map.get(skill) : priorFor(skill, analyses).prior);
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
 * the nice-to-have ones not yet mastered.
 */
function chooseTargets(analysis, pOf) {
  const all = (analysis.results || []).map((r) => ({
    skill: canonicalSkill(r.canonical || r.jdSkill),
    name: r.jdSkill,
    importance: r.importance,
  }));
  const unique = [...new Map(all.map((t) => [t.skill, t])).values()].map((t) => ({ ...t, pStart: pOf(t.skill) }));
  const open = (imp) => unique.filter((t) => t.importance === imp && t.pStart < MASTERED_AT);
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
  const answers = await Answer.find({ session: sessionId, evaluation: { $exists: true } }).select('questionIndex').lean();
  const answeredIdx = new Set(answers.map((a) => a.questionIndex));

  // per-skill state in this session
  const asked = new Map();
  const answeredCount = new Map();
  for (const q of session.questions) {
    const k = q.canonicalSkills[0];
    asked.set(k, (asked.get(k) || 0) + 1);
    if (answeredIdx.has(q.index)) answeredCount.set(k, (answeredCount.get(k) || 0) + 1);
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
  }));

  // try the selection; if no item can be found for a skill even after writing new ones, drop it
  for (let attempt = 0; attempt < ad.targets.length; attempt++) {
    const pick = selectNext({ goal: ad.goal, skills: candidates, lastSkill });
    if (!pick) break;
    const seenForSkill = (text) => seen.some((x) => x.skills.includes(pick.skill) && isNearDup(text, x.text));
    const tryLevels = [pick.level, ...LEVELS.filter((l) => l !== pick.level)];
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
      if (item || pass === 1) break;
      // nothing in the bank: write a batch for this skill + the next most likely skills
      // the other skills most likely to be asked next (same priority as practice: required, weakest)
      const imp = (c) => ADAPTIVE.importance[c.importance] ?? 1;
      const others = candidates
        .filter((c) => c.skill !== pick.skill && !c.stopped && c.p < MASTERED_AT)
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

    const question = {
      index: session.questions.length,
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
        reason: level === pick.level ? pick.reason : `${pick.reason} (No unused ${pick.level} question was available, so a ${level} one is used.)`,
        infoGain: pick.infoGain,
        predictedSuccess: pick.predictedSuccess,
        pBefore: pick.p,
      },
    };
    // $push: never rewrite the questions array (it is loaded without reference answers)
    await InterviewSession.updateOne({ _id: sessionId, 'questions.index': { $ne: question.index } }, { $push: { questions: question } });
    return { appended: question };
  }
  const allMastered = candidates.every((c) => c.p >= MASTERED_AT);
  return { ended: allMastered ? 'All target skills are mastered.' : 'No more useful questions for the remaining skills in this session.' };
}

/** Start an adaptive session for an analysis. */
export async function startAdaptive({ user, analysis, analyses, goal, attemptNumber }) {
  const pOf = await masteryMap(user._id, analyses);
  const targets = chooseTargets(analysis, pOf);
  if (!targets.length) throw httpError(409, 'All skills from this job description are already mastered.');

  const session = await InterviewSession.create({
    user: user._id,
    analysis: analysis._id,
    phase: 'practice', // legacy field from the dropped study; adaptive sessions are never "baseline"
    mode: 'adaptive',
    preset: 'adaptive',
    attemptNumber,
    questions: [],
    adaptive: { goal, maxQuestions: ADAPTIVE.maxQuestions, targets, stopped: [] },
    scoring: { status: 'running', total: 0, done: 0, startedAt: new Date() }, // scored answer by answer
    config: { genModel: modelInfo('questions').genModel, promptVersion: `${BANK.promptVersion}/${BANK.rubricVersion}` },
  });
  const first = await appendNext(session._id, analyses);
  if (first.ended) {
    await InterviewSession.deleteOne({ _id: session._id });
    throw httpError(503, `Could not prepare a question: ${first.ended}`);
  }
  return session;
}

const advancing = new Map(); // sessionId -> promise (one advance at a time per session)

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
  const before = new Map(session.adaptive.targets.map((t) => [t.skill, null]));
  const preDocs = await SkillMastery.find({ user: session.user, skill: { $in: [...before.keys()] } }).select('skill p').lean();
  preDocs.forEach((d) => before.set(d.skill, d.p));

  let lastEvaluation = null;
  let lastAnswer = null;
  for (const a of unscored) {
    const q = session.questions[a.questionIndex];
    lastEvaluation = await evaluateAnswer(a, q);
    lastAnswer = a;
    if (q.itemId && a.status !== 'not_reached') await recordItemAnswer(q.itemId, lastEvaluation.score);
    const feedback = session.adaptive.goal === 'practice' ? { feedbackShownAt: new Date() } : {};
    await Answer.updateOne({ _id: a._id }, { $set: { itemId: q.itemId, ...feedback } });
  }
  await InterviewSession.updateOne(
    { _id: sessionId },
    { $set: { 'scoring.done': await Answer.countDocuments({ session: sessionId, evaluation: { $exists: true } }), 'scoring.total': session.questions.length } }
  );

  const next = await appendNext(sessionId, analyses);
  // mastery after (appendNext recomputed it)
  const postDocs = await SkillMastery.find({ user: session.user, skill: { $in: [...before.keys()] } }).select('skill p').lean();
  const after = new Map(postDocs.map((d) => [d.skill, d.p]));
  // For the skill just answered: "before" = P right before this answer, i.e. AFTER the learning step
  // from feedback seen since the last answer; "beforeLearning" = the stored value before that step
  // (so "2 % → 3 % after a weak answer" is shown as "7 % after learning → 3 %").
  const postFull = await SkillMastery.find({ user: session.user, skill: { $in: [...before.keys()] } }).select('skill evidence').lean();
  const stepOf = new Map();
  for (const d of postFull) {
    const step = lastAnswer && d.evidence.find((e) => String(e.answer) === String(lastAnswer._id));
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
    };
  });

  if (next.ended) {
    await InterviewSession.updateOne(
      { _id: sessionId, status: 'in_progress' },
      { $set: { status: 'completed', completedAt: new Date(), 'adaptive.endReason': next.ended, 'scoring.status': 'done', 'scoring.finishedAt': new Date() } }
    );
  }
  return {
    evaluation: lastEvaluation,
    answer: lastAnswer,
    masteryChange,
    ended: next.ended || null,
  };
}
