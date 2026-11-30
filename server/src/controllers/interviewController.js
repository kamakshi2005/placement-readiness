import mongoose from 'mongoose';
import Analysis from '../models/Analysis.js';
import InterviewSession from '../models/InterviewSession.js';
import Answer from '../models/Answer.js';
import { PRESETS, TIME_LIMITS, GRACE_SEC, GAP_SHARE, MAX_ANSWER_CHARS } from '../config/interview.js';
import { buildPlan } from '../services/interviewPlanner.js';
import { generateQuestions, QUESTION_PROMPT_VERSION, QUESTION_TEMPERATURE } from '../services/questionGenerator.js';
import { modelInfo } from '../services/llm.js';
import AnswerEvaluation from '../models/AnswerEvaluation.js';
import { normalizeKeyPoints } from '../services/questionGenerator.js';
import { queueSessionScoring } from '../services/scoring/evaluateSession.js';
import { startAdaptive, advanceAdaptive, resolveRetry } from '../services/adaptive/adaptiveSession.js';
import SkillMastery from '../models/SkillMastery.js';
import { probeAllowed, writeProbe, followUpQuestion } from '../services/followups/probe.js';
import { withSessionLock } from '../services/sessionLock.js';
import { followUpAffectsMastery } from '../config/followups.js';

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });

// What the student may see of a question DURING the interview: no skills, no difficulty,
// and never the reference answer (so the test isn't given away).
const liveQuestion = (q) => ({
  index: q.index,
  category: q.category,
  text: q.text,
  timeLimitSec: q.timeLimitSec,
  kind: q.kind || 'main',
  ...(q.kind === 'followup' && { quote: q.followUp?.quote?.text }), // "You wrote: …"
  ...(q.kind === 'retry' && { hint: q.hint?.text }),
});

/** Numbering that ignores follow-ups/retries: "Question 3 of 8", "Follow-up to question 3" */
function numbering(session, q) {
  // adaptive: follow-ups and retries count towards the 10-question limit, so they are numbered too
  if (session.mode === 'adaptive') return { number: q.index + 1, mainTotal: session.adaptive?.maxQuestions };
  const mains = session.questions.filter((x) => (x.kind || 'main') === 'main');
  const mainIdx = (x) => mains.findIndex((m) => m.index === x.index);
  const anchor = (q.kind || 'main') === 'main' ? q : session.questions[q.parentIndex];
  return { number: mainIdx(anchor) + 1, mainTotal: mains.length };
}

/** The analyses fields the mastery priors need */
const userAnalyses = (userId) => Analysis.find({ user: userId }).select('createdAt results.jdSkill results.canonical results.status').lean();

/** What the student sees of a scored answer (results page AND practice feedback use this) */
function evaluationView(e) {
  if (!e) return null;
  return {
    method: e.method,
    autoReason: e.autoReason,
    timedOut: e.timedOut,
    score: e.score,
    scoreMin: e.scoreMin,
    scoreMax: e.scoreMax,
    uncertain: e.uncertain,
    uncertainReasons: e.uncertainReasons,
    confidence: e.confidence,
    keyPoints: e.keyPoints,
    errors: (e.errorSpans || []).filter((x) => x.accepted), // only majority-confirmed errors are shown
    dimensions: e.dimensions,
    feedback: e.feedback,
    refSimilarity: e.refSimilarity,
    runs: (e.runs || []).map((r) => ({ variant: r.variant, overall: r.overall })),
    version: e.version,
  };
}

/** Adaptive sessions: goal, current mastery of the target skills, stopped skills */
async function adaptiveView(session) {
  if (session.mode !== 'adaptive' || !session.adaptive) return null;
  const docs = await SkillMastery.find({ user: session.user, skill: { $in: session.adaptive.targets.map((t) => t.skill) } })
    .select('skill p range status')
    .lean();
  const now = new Map(docs.map((d) => [d.skill, d]));
  return {
    goal: session.adaptive.goal,
    maxQuestions: session.adaptive.maxQuestions,
    endReason: session.adaptive.endReason,
    stopped: session.adaptive.stopped,
    targets: session.adaptive.targets.map((t) => ({
      skill: t.skill,
      name: t.name,
      importance: t.importance,
      pStart: t.pStart,
      pNow: now.get(t.skill)?.p ?? t.pStart,
      range: now.get(t.skill)?.range,
      status: now.get(t.skill)?.status,
    })),
  };
}

async function loadOwnSession(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw httpError(404, 'Interview not found');
  const s = await InterviewSession.findById(req.params.id); // reference answers excluded (select:false)
  if (!s || (!s.user.equals(req.user._id) && req.user.role !== 'admin')) throw httpError(404, 'Interview not found');
  return s;
}

/**
 * Save the answer for question `idx` and move the session to the next question.
 * Safe against double submits: the unique (session, questionIndex) index rejects a second
 * answer, and the session only advances if it is still on `idx`.
 */
async function recordAnswer(session, idx, { text, status }) {
  await saveAnswer(session, idx, { text, status });
  await advanceSession(session, idx);
}

/** Save the Answer document for question `idx` (does not move the session on) */
async function saveAnswer(session, idx, { text, status }) {
  const q = session.questions[idx];
  const now = new Date();
  try {
    await Answer.create({
      user: session.user,
      session: session._id,
      analysis: session.analysis,
      questionIndex: idx,
      category: q.category,
      skills: q.skills,
      canonicalSkills: q.canonicalSkills,
      skillSource: q.skillSource,
      difficulty: q.difficulty,
      phase: session.phase,
      mode: session.mode,
      studyGroup: session.studyGroup,
      attemptNumber: session.attemptNumber,
      text: (text || '').slice(0, MAX_ANSWER_CHARS),
      status,
      shownAt: q.shownAt,
      submittedAt: status === 'not_reached' ? undefined : now,
      timeTakenSec: q.shownAt && status !== 'not_reached' ? Math.round((now - q.shownAt) / 1000) : undefined,
      timeLimitSec: q.timeLimitSec,
      itemId: q.itemId,
      kind: q.kind || 'main',
      parentIndex: q.parentIndex,
      ...(q.kind === 'retry' && { hinted: true }),
    });
  } catch (e) {
    // Answer already saved (e.g. crash between the two writes last time) -> just advance
    if (e.code !== 11000) throw e;
  }
}

/** Move the session past question `idx` (completes a fixed interview after its last question) */
async function advanceSession(session, idx) {
  const now = new Date();
  // adaptive sessions keep appending questions, so they are ended by the engine, not here
  const last = session.mode !== 'adaptive' && idx === session.questions.length - 1;
  const update = last
    ? { $set: { currentIndex: idx + 1, status: 'completed', completedAt: now } }
    : { $set: { currentIndex: idx + 1 } };
  const res = await InterviewSession.updateOne({ _id: session._id, currentIndex: idx, status: 'in_progress' }, update);
  session.currentIndex = idx + 1;
  if (last) {
    session.status = 'completed';
    session.completedAt = now;
    // Phase 1: score the finished interview in the background (only the request that
    // actually completed it starts scoring, so a double submit can't start it twice)
    if (res.modifiedCount) queueSessionScoring(session._id);
  }
}

/**
 * Fixed interviews (Phase 4): after a main answer, maybe write a probing follow-up (time-boxed) and
 * insert it right after that question. Later questions are not answered yet, so renumbering them is
 * safe; the whole array is replaced in ONE conditional update (loaded WITH reference answers).
 * Every attempt is logged on the session (asked or why not, and how long it took).
 * @returns true if a follow-up was inserted
 */
async function maybeInsertFollowUp(session, idx, { text, status }) {
  const q = session.questions[idx];
  const allowed = probeAllowed({ question: q, answer: { text, status }, questions: session.questions, adaptive: false });
  if (!allowed.ok) return false;
  const full = await InterviewSession.findById(session._id).select('+questions.reference').lean();
  const result = await writeProbe({ question: full.questions[idx], answer: text });
  const log = { parentIndex: q.index, asked: !!result.followUp, reason: result.skipped, rejected: result.rejected, ms: result.followUp?.ms ?? result.ms, at: new Date() };
  if (!result.followUp) {
    await InterviewSession.updateOne({ _id: session._id }, { $push: { followUpLog: log } });
    return false;
  }
  const questions = [
    ...full.questions.slice(0, idx + 1),
    followUpQuestion(full.questions[idx], result.followUp, idx + 1),
    ...full.questions.slice(idx + 1).map((x) => ({ ...x, index: x.index + 1, ...(x.parentIndex != null && x.parentIndex > idx && { parentIndex: x.parentIndex + 1 }) })),
  ];
  const res = await InterviewSession.updateOne(
    { _id: session._id, currentIndex: idx, status: 'in_progress', questions: { $size: full.questions.length } },
    { $set: { questions }, $push: { followUpLog: log } }
  );
  return res.modifiedCount === 1;
}

/**
 * Return the current question, starting its timer on first view. If the student was away
 * longer than the time limit (+ grace), the question is recorded as timed out and the next
 * one is served — so refreshing or leaving the page never resets or pauses the timer.
 */
async function currentPayload(session) {
  let lastResult = null; // adaptive: the answer just scored + mastery change
  while (session.status === 'in_progress') {
    // Practice (Phase 4): a hint + second attempt is on offer -> wait for the student's choice
    if (session.mode === 'adaptive' && session.adaptive?.pendingRetry && session.currentIndex >= session.questions.length) {
      return { status: 'in_progress', total: session.questions.length, retryOffer: await retryOfferView(session), ...(await adaptiveExtras(session, lastResult)) };
    }
    // Adaptive: the current question was answered -> score it now and append the next one (or end)
    if (session.mode === 'adaptive' && session.currentIndex >= session.questions.length) {
      lastResult = await advanceAdaptive(session._id, await userAnalyses(session.user));
      session = await InterviewSession.findById(session._id);
      continue;
    }
    const idx = session.currentIndex;
    const q = session.questions[idx];
    const now = new Date();
    if (!q.shownAt) {
      q.shownAt = now;
      // targeted $set: never rewrite the whole questions array (it was loaded without references)
      await InterviewSession.updateOne(
        { _id: session._id, currentIndex: idx, [`questions.${idx}.shownAt`]: { $exists: false } },
        { $set: { [`questions.${idx}.shownAt`]: now } }
      );
    }
    const elapsed = (now - q.shownAt) / 1000;
    if (elapsed > q.timeLimitSec + GRACE_SEC) {
      await recordAnswer(session, idx, { text: '', status: 'timed_out' });
      continue;
    }
    // retry: show the first attempt again next to the hint
    const firstAnswer =
      q.kind === 'retry' ? (await Answer.findOne({ session: session._id, questionIndex: q.parentIndex }).select('text').lean())?.text : undefined;
    return {
      status: 'in_progress',
      total: session.questions.length,
      question: {
        ...liveQuestion(q),
        ...numbering(session, q),
        ...(firstAnswer != null && { firstAnswer }),
        ...(session.mode === 'adaptive' && { reason: q.selection?.reason, skill: q.skills[0] }),
      },
      remainingSec: Math.max(0, Math.round(q.timeLimitSec - elapsed)),
      ...(await adaptiveExtras(session, lastResult)),
    };
  }
  return { status: session.status, total: session.questions.length, ...(await adaptiveExtras(session, lastResult)) };
}

/** Adaptive payload parts: mastery of the targets, and (practice only) feedback on the last answer */
async function adaptiveExtras(session, lastResult) {
  if (session.mode !== 'adaptive') return {};
  const out = { adaptive: await adaptiveView(session) };
  // practice shows feedback right away (assessment gives none until the end); a retry offer shows
  // no feedback yet: the key points would give the second attempt away
  if (lastResult && !lastResult.retryOffered) {
    out.lastResult = {
      masteryChange: lastResult.masteryChange,
      ended: lastResult.ended,
      ...(session.adaptive.goal === 'practice' && lastResult.cards?.length && { cards: lastResult.cards.map((c) => feedbackCard(session, c)) }),
    };
  }
  return out;
}

/** One practice feedback card: the question, the answer and its evaluation (first attempt, or retry) */
function feedbackCard(session, { answer, evaluation }) {
  const q = session.questions[answer.questionIndex];
  return {
    questionIndex: answer.questionIndex,
    kind: q?.kind || 'main',
    questionText: q?.text,
    questionSkill: q?.skills?.[0],
    questionLevel: q?.difficulty,
    questionReason: q?.selection?.reason,
    hint: q?.hint?.text,
    answerText: answer.text,
    answerStatus: answer.status,
    evaluation: evaluationView(evaluation?.toObject ? evaluation.toObject() : evaluation),
  };
}

/** Practice: what the student sees when a hint + second attempt is offered (score only, no feedback yet) */
async function retryOfferView(session) {
  const pr = session.adaptive.pendingRetry;
  const q = session.questions[pr.parentIndex];
  const a = await Answer.findOne({ session: session._id, questionIndex: pr.parentIndex }).select('text score scoreMin scoreMax').lean();
  return {
    parentIndex: pr.parentIndex,
    questionText: q.text,
    skill: q.skills?.[0],
    level: q.difficulty,
    answerText: a?.text,
    score: a?.score,
    scoreMin: a?.scoreMin,
    scoreMax: a?.scoreMax,
  };
}

// POST /api/interviews  { analysisId, mode?, preset? }
export async function startInterview(req, res) {
  const { analysisId } = req.body;
  if (!mongoose.isValidObjectId(analysisId)) throw httpError(400, 'Choose an analysis to base the interview on');
  const analysis = await Analysis.findOne({ _id: analysisId, user: req.user._id });
  if (!analysis) throw httpError(404, 'Analysis not found');

  const open = await InterviewSession.findOne({ user: req.user._id, status: 'in_progress' }).select('_id');
  if (open) throw httpError(409, 'You already have an interview in progress. Finish or abandon it first.', { sessionId: open._id });

  // ---- Phase 3: adaptive practice / assessment (one question at a time from the item bank) ----
  if (req.body.mode === 'adaptive') {
    const goal = req.body.goal === 'assess' ? 'assess' : 'practice';
    try {
      const session = await startAdaptive({
        user: req.user,
        analysis,
        analyses: await userAnalyses(req.user._id),
        goal,
        attemptNumber: (await InterviewSession.countDocuments({ user: req.user._id })) + 1,
      });
      return res.status(201).json({ session: { _id: session._id, mode: 'adaptive', goal, total: 1 } });
    } catch (e) {
      if (e.code === 11000) throw httpError(409, 'You already have an interview in progress.');
      throw e;
    }
  }

  // ---- Phase and mode (study design) ----
  // Everyone's first completed interview on an analysis is the BASELINE, in gap mode.
  // After that: Group A practises in general mode, Group B gets targeted practice (Module 5),
  // students outside the study choose freely. The post-test is started in Module 5.
  const group = req.user.studyGroup ?? null;
  const baselineDone = await InterviewSession.exists({
    user: req.user._id,
    analysis: analysis._id,
    phase: 'baseline',
    status: 'completed',
  });
  let phase, mode;
  if (!baselineDone) {
    phase = 'baseline';
    mode = 'gap';
  } else if (group === 'A') {
    phase = 'practice';
    mode = 'general';
  } else if (group === 'B') {
    throw httpError(409, 'Targeted practice for your study group is not available yet (coming in Module 5).');
  } else {
    phase = 'practice';
    mode = ['gap', 'general'].includes(req.body.mode) ? req.body.mode : 'gap';
  }
  // Study participants always get the short study preset, so both groups are comparable
  const preset = group ? 'study' : PRESETS[req.body.preset] ? req.body.preset : 'standard';

  // ---- Plan (code) + texts (LLM) ----
  const { plan, counts } = buildPlan({ analysis, mode, preset });
  const earlier = await InterviewSession.find({ user: req.user._id, analysis: analysis._id }).select('questions.text').lean();
  const previousQuestions = earlier.flatMap((s) => s.questions.map((q) => q.text)).slice(-30);

  const { questions: written, meta: qMeta } = await generateQuestions({ plan, analysis, previousQuestions });

  try {
    const session = await InterviewSession.create({
      user: req.user._id,
      analysis: analysis._id,
      phase,
      mode,
      studyGroup: group,
      preset,
      counts,
      attemptNumber: (await InterviewSession.countDocuments({ user: req.user._id })) + 1,
      questions: plan.map((p, i) => ({ ...p, text: written[i].text, reference: written[i].reference })),
      config: {
        genModel: modelInfo('questions').genModel,
        questionModelVersion: qMeta.modelVersion, // the model that actually wrote them
        ...(qMeta.repair && { repair: qMeta.repair }),
        promptVersion: QUESTION_PROMPT_VERSION,
        temperature: QUESTION_TEMPERATURE,
        gapShare: GAP_SHARE,
        timeLimits: TIME_LIMITS,
        graceSec: GRACE_SEC,
      },
    });
    res.status(201).json({ session: { _id: session._id, phase, mode, preset, total: session.questions.length } });
  } catch (e) {
    // unique "one in-progress interview" index: a second start raced this one
    if (e.code === 11000) throw httpError(409, 'You already have an interview in progress.');
    throw e;
  }
}

// GET /api/interviews/:id/current
export async function getCurrent(req, res) {
  const first = await loadOwnSession(req);
  // same lock as submitting: a refresh while a follow-up is being written waits for it
  res.json(await withSessionLock(first._id, async () => currentPayload(await InterviewSession.findById(first._id))));
}

// POST /api/interviews/:id/answer  { index, text, action: 'submit' | 'skip' | 'timeout' }
export async function submitAnswer(req, res) {
  const first = await loadOwnSession(req);
  if (!first.user.equals(req.user._id)) throw httpError(403, 'Only the student can answer their interview');

  // one request at a time per session: writing a follow-up can take up to 15 s after the answer is saved
  const out = await withSessionLock(first._id, async () => {
    let session = await InterviewSession.findById(first._id);
    if (session.status !== 'in_progress') throw httpError(409, 'This interview is already finished');

    const idx = Number(req.body.index);
    if (idx !== session.currentIndex || idx >= session.questions.length) {
      // stale tab or double click: tell the client where the interview really is
      return { stale: true, current: await currentPayload(session) };
    }

    const q = session.questions[idx];
    const text = String(req.body.text ?? '');
    const elapsed = q.shownAt ? (Date.now() - q.shownAt) / 1000 : 0;

    let status;
    if (req.body.action === 'skip') status = 'skipped';
    else if (req.body.action === 'timeout' || elapsed > q.timeLimitSec + GRACE_SEC) status = 'timed_out';
    else status = text.trim() ? 'answered' : 'skipped';

    await saveAnswer(session, idx, { text, status });
    // Phase 4, fixed interviews: maybe a probing follow-up right after this question (assessment
    // sessions do this in the adaptive engine, after scoring the answer)
    if (session.mode !== 'adaptive' && (await maybeInsertFollowUp(session, idx, { text, status }))) {
      session = await InterviewSession.findById(session._id);
    }
    await advanceSession(session, idx);
    return { recorded: status, ...(await currentPayload(session)) };
  });
  if (out.stale) return res.status(409).json({ message: 'That question was already answered', current: out.current });
  res.json(out);
}

// POST /api/interviews/:id/retry  { accept: true | false } — practice: take the hint + second attempt, or
// see the feedback for the first attempt
export async function answerRetryOffer(req, res) {
  const first = await loadOwnSession(req);
  if (!first.user.equals(req.user._id)) throw httpError(403, 'Only the student can answer their interview');
  const out = await withSessionLock(first._id, async () => {
    const session = await InterviewSession.findById(first._id);
    if (session.status !== 'in_progress' || !session.adaptive?.pendingRetry) return { stale: true, current: await currentPayload(session) };
    const lastResult = await resolveRetry(session._id, !!req.body.accept, await userAnalyses(session.user));
    const fresh = await InterviewSession.findById(session._id);
    return lastResult ? { ...(await currentPayloadAfter(fresh, lastResult)) } : await currentPayload(fresh);
  });
  if (out.stale) return res.status(409).json({ message: 'That offer was already answered', current: out.current });
  res.json(out);
}

/** currentPayload, carrying the feedback of a declined retry offer */
async function currentPayloadAfter(session, lastResult) {
  const payload = await currentPayload(session);
  return { ...payload, ...(await adaptiveExtras(session, lastResult)) };
}

// POST /api/interviews/:id/abandon — remaining questions are stored as "not_reached"
export async function abandonInterview(req, res) {
  const session = await loadOwnSession(req);
  if (!session.user.equals(req.user._id)) throw httpError(403, 'Only the student can abandon their interview');
  if (session.status !== 'in_progress') throw httpError(409, 'This interview is already finished');

  for (let i = session.currentIndex; i < session.questions.length; i++) {
    await Answer.updateOne(
      { session: session._id, questionIndex: i },
      {
        $setOnInsert: {
          user: session.user, session: session._id, analysis: session.analysis, questionIndex: i,
          category: session.questions[i].category, skills: session.questions[i].skills,
          canonicalSkills: session.questions[i].canonicalSkills, skillSource: session.questions[i].skillSource,
          difficulty: session.questions[i].difficulty, phase: session.phase, mode: session.mode,
          studyGroup: session.studyGroup, attemptNumber: session.attemptNumber, text: '',
          status: 'not_reached', shownAt: session.questions[i].shownAt, timeLimitSec: session.questions[i].timeLimitSec,
          kind: session.questions[i].kind || 'main', parentIndex: session.questions[i].parentIndex,
        },
      },
      { upsert: true }
    );
  }
  const upd = await InterviewSession.updateOne(
    { _id: session._id, status: 'in_progress' },
    { $set: { status: 'abandoned', completedAt: new Date() }, $unset: { 'adaptive.pendingRetry': 1 } }
  );
  if (upd.modifiedCount) queueSessionScoring(session._id); // answered questions still get scored
  res.json({ status: 'abandoned' });
}

// GET /api/interviews/:id/results — scoring progress + per-answer evaluations + per-skill table
export async function getResults(req, res) {
  const session = await loadOwnSession(req);
  if (session.status === 'in_progress') throw httpError(409, 'The interview is still in progress');

  const answers = await Answer.find({ session: session._id }).sort({ questionIndex: 1 }).lean();
  const evalIds = answers.map((a) => a.evaluation).filter(Boolean);
  const evals = new Map(
    (await AnswerEvaluation.find({ _id: { $in: evalIds } }).select('-runs.raw').lean()).map((e) => [String(e._id), e])
  );

  const items = session.questions.map((q) => {
    const a = answers.find((x) => x.questionIndex === q.index);
    const e = a?.evaluation ? evals.get(String(a.evaluation)) : null;
    return {
      index: q.index,
      kind: q.kind || 'main',
      parentIndex: q.parentIndex,
      // follow-up: why we asked it (purpose + the student's own words); retry: the hint shown
      ...(q.kind === 'followup' && { followUp: { purpose: q.followUp?.purpose, quote: q.followUp?.quote?.text } }),
      ...(q.kind === 'retry' && { hint: q.hint?.text }),
      category: q.category,
      text: q.text,
      skills: q.skills,
      skillSource: q.skillSource,
      difficulty: q.difficulty,
      answer: a ? { text: a.text, status: a.status, timeTakenSec: a.timeTakenSec, referenceShown: a.referenceShown } : null,
      selection: q.selection, // adaptive: why this question was chosen
      evaluation: evaluationView(e),
    };
  });

  // Per-skill summary + overall: average score of the scored MAIN answers (follow-ups and hinted retries are
  // shown with their own scores, but are not independent questions, so they don't enter the averages)
  const skills = new Map();
  for (const it of items) {
    if (!it.evaluation || it.kind !== 'main') continue;
    for (const s of it.skills) {
      const row = skills.get(s) || { skill: s, scores: [], uncertain: false };
      row.scores.push(it.evaluation.score);
      row.uncertain ||= it.evaluation.uncertain;
      skills.set(s, row);
    }
  }
  const scored = items.filter((it) => it.evaluation && it.kind === 'main');
  if (scored.length && session.user.equals(req.user._id) && !session.resultsViewedAt) {
    await InterviewSession.updateOne({ _id: session._id, resultsViewedAt: { $exists: false } }, { $set: { resultsViewedAt: new Date() } });
  }
  res.json({
    adaptive: await adaptiveView(session),
    followUpsAffectMastery: followUpAffectsMastery(),
    scoring: { status: session.scoring?.status || 'none', total: session.scoring?.total, done: session.scoring?.done, error: session.scoring?.error },
    overall: scored.length ? Math.round(scored.reduce((t, it) => t + it.evaluation.score, 0) / scored.length) : null,
    items,
    skills: [...skills.values()].map((r) => ({
      skill: r.skill,
      questions: r.scores.length,
      score: Math.round(r.scores.reduce((t, x) => t + x, 0) / r.scores.length),
      min: Math.min(...r.scores),
      max: Math.max(...r.scores),
      uncertain: r.uncertain,
    })),
  });
}

// POST /api/interviews/:id/answers/:index/reference — returns the model answer and records
// that the student saw it (referenceShown), so later phases can discount repeat questions.
export async function showReference(req, res) {
  const session = await loadOwnSession(req);
  if (session.status === 'in_progress') throw httpError(409, 'Model answers are shown after the interview');
  const idx = Number(req.params.index);
  const q = await InterviewSession.findById(session._id).select('+questions.reference').lean();
  const question = q?.questions?.[idx];
  if (!question) throw httpError(404, 'Question not found');

  // Only the student's own viewing counts (an admin looking doesn't mark it as seen)
  if (session.user.equals(req.user._id)) {
    await Answer.updateOne(
      { session: session._id, questionIndex: idx, referenceShown: { $ne: true } },
      { $set: { referenceShown: true, referenceShownAt: new Date() } }
    );
  }
  res.json({
    reference: { answer: question.reference?.answer || '', keyPoints: normalizeKeyPoints(question.reference?.keyPoints) },
  });
}

// GET /api/interviews — the student's interviews, newest first
export async function listInterviews(req, res) {
  const sessions = await InterviewSession.find({ user: req.user._id })
    .sort({ createdAt: -1 })
    .select('phase mode preset status attemptNumber currentIndex questions.index createdAt completedAt analysis adaptive.goal')
    .populate('analysis', 'jdTitle')
    .lean();
  res.json({
    interviews: sessions.map(({ questions, analysis, ...s }) => ({
      ...s,
      jdTitle: analysis?.jdTitle,
      analysisId: analysis?._id,
      total: questions.length,
    })),
  });
}

// GET /api/interviews/:id — summary. Questions + answers only once the interview is over.
export async function getInterview(req, res) {
  const session = await loadOwnSession(req);
  const base = {
    _id: session._id,
    analysis: session.analysis,
    phase: session.phase,
    mode: session.mode,
    preset: session.preset,
    status: session.status,
    attemptNumber: session.attemptNumber,
    total: session.questions.length,
    currentIndex: session.currentIndex,
    createdAt: session.createdAt,
    completedAt: session.completedAt,
  };
  if (session.status === 'in_progress') return res.json({ interview: base });

  const answers = await Answer.find({ session: session._id }).lean();
  const byIdx = new Map(answers.map((a) => [a.questionIndex, a]));
  res.json({
    interview: {
      ...base,
      // skills/difficulty/source revealed after the interview; reference answers stay hidden
      // (Module 4 decides how much of them to show as feedback)
      questions: session.questions.map((q) => {
        const a = byIdx.get(q.index);
        return {
          index: q.index, kind: q.kind || 'main', parentIndex: q.parentIndex, category: q.category, text: q.text, skills: q.skills, skillSource: q.skillSource,
          difficulty: q.difficulty, timeLimitSec: q.timeLimitSec,
          answer: a ? { text: a.text, status: a.status, timeTakenSec: a.timeTakenSec } : null,
        };
      }),
    },
  });
}
