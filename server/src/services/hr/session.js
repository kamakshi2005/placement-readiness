// Phase 9: HR practice sessions. They are adaptive interview sessions with adaptive.domain = 'hr', so the timer,
// refresh, answer saving, job queue and polling are the technical ones; this file holds what differs:
//   - question choice: weakest HR skill first (practice only: unpractised first, then the lowest recent score),
//     never the same skill twice in a row while others remain, ≤ HR.maxPerSkill main questions per skill,
//     personalised (template) questions preferred, nothing the student answered in the last HR.noRepeatDays days
//     while other questions remain;
//   - the skill's guide card before its first question in a session (first time ever: shown; later: "Want a quick
//     refresher?");
//   - scoring with prompt hr1 (scoring/hrScorer.js) and code-built feedback (hr/feedback.js);
//   - the second attempt (D6): offered after EVERY answer with text, AFTER the feedback ("Try again using the
//     feedback"); half weight with the hinted guess. Retries do not count towards the session length (the length is
//     the number of different questions), so a 5-question session has at most 10 answers.
import InterviewSession from '../../models/InterviewSession.js';
import Answer from '../../models/Answer.js';
import Analysis from '../../models/Analysis.js';
import AnswerEvaluation from '../../models/AnswerEvaluation.js';
import LessonView from '../../models/LessonView.js';
import SkillMastery from '../../models/SkillMastery.js';
import { HR, HR_ENABLED, HR_SKILLS, hrKey } from '../../config/domains.js';
import { HR_PRACTICE_ONLY } from '../../config/reliability.js';
import { loadHrContent, hrContentApproved, hrCardView, contentHash, isApproved } from './content.js';
import { personalisedQuestions } from './templates.js';
import { hrFeedback, withoutFigures } from './feedback.js';
import { scoreHrAnswerText } from '../scoring/hrScorer.js';
import { HR_PROMPT_VERSION } from '../scoring/hrRubric.js';
import { recomputeMastery } from '../mastery/masteryService.js';
import { seededRandom } from '../mastery/bkt.js';

// the scorer (prompt hr1); tests swap in a fake so the API flow runs without AI (the scorer itself is tested by replay)
let scoreHr = scoreHrAnswerText;
export const setHrScorerForTests = (fn) => {
  scoreHr = fn || scoreHrAnswerText;
};

export const HR_TIME = { timedSec: 180, untimedSec: 1200 }; // untimed: a 20-minute safety limit, no visible clock
const DAY = 24 * 3600 * 1000;
const httpError = (status, message) => Object.assign(new Error(message), { status });

/**
 * The HR round is open when HR_ENABLED and all 8 cards + the question set are approved (D2, plan §8).
 * HR_ALLOW_DRAFT=1 opens it with draft content for tests and local trials; never set it in production.
 */
export function hrOpen() {
  return HR_ENABLED && (process.env.HR_ALLOW_DRAFT === '1' || hrContentApproved());
}

// ---------------- pure selection ----------------

/**
 * Which HR skill next?
 * @param skills [{ skill, id, name, p, confirmed, practice: { answers, mean }, recent: [scores], asked }]
 *   asked = MAIN questions on the skill in this session; exhausted = no question left
 */
export function selectHrSkill({ skills, lastSkill, practiceOnly = HR_PRACTICE_ONLY, maxPerSkill = HR.maxPerSkill }) {
  let open = skills.filter((s) => s.asked < maxPerSkill && !s.exhausted && (practiceOnly || !s.confirmed));
  if (!open.length) return null;
  const notLast = open.filter((s) => s.skill !== lastSkill);
  if (notLast.length) open = notLast;
  const order = (s) => HR_SKILLS.findIndex((x) => hrKey(x.id) === s.skill);
  const recentMean = (s) => (s.recent?.length ? s.recent.reduce((t, x) => t + x, 0) / s.recent.length : -1);
  const key = practiceOnly
    ? // no measurement: spread over the skills first, then unpractised ones, then the lowest recent scores
      (s) => [s.asked, s.practice?.answers ? 1 : 0, recentMean(s), order(s)]
    : (s) => [s.p, order(s)]; // weakest first
  return [...open].sort((a, b) => {
    const ka = key(a);
    const kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  })[0];
}

/**
 * Which question for this skill? Personalised questions first if the skill has any; not asked in this session; not
 * answered in the last 30 days while others remain (then the one answered longest ago).
 * @param recent Map questionId -> last answered time (ms)
 */
export function chooseHrQuestion({ skillId, standard, personalised, askedIds, recent = new Map(), seed }) {
  const notAsked = (q) => !askedIds.has(q.id);
  const own = personalised.filter((q) => q.skill === skillId && notAsked(q));
  const std = standard.filter((q) => q.skill === skillId && notAsked(q));
  const rnd = seededRandom(seed);
  const pickFrom = (list) => list[Math.floor(rnd() * list.length)];
  const cutoff = Date.now() - HR.noRepeatDays * DAY;
  const fresh = (q) => !recent.has(q.id) || recent.get(q.id) < cutoff;
  for (const pool of [own.filter(fresh), std.filter(fresh)]) if (pool.length) return pickFrom(pool);
  const all = [...own, ...std];
  if (!all.length) return null;
  return all.sort((a, b) => (recent.get(a.id) ?? 0) - (recent.get(b.id) ?? 0))[0];
}

// ---------------- sessions ----------------

const skillName = (id) => HR_SKILLS.find((s) => s.id === id)?.name || id;

/** Start an HR practice session (the first question / card is prepared by the adaptive_step job) */
export async function startHr({ user, length, company, timed = false, attemptNumber }) {
  if (!hrOpen()) throw httpError(403, 'HR practice opens after its guide cards and questions have been reviewed.');
  const maxQuestions = HR.sessionLengths.includes(Number(length)) ? Number(length) : HR.sessionLengths[0];
  const latest = await Analysis.findOne({ user: user._id }).sort({ createdAt: -1 }).select('_id').lean();
  const snaps = await SkillMastery.find({ user: user._id, domain: 'hr' }).select('skill p').lean();
  const pOf = new Map(snaps.map((s) => [s.skill, s.p]));
  const comp = String(company || '').trim().slice(0, 60);
  return InterviewSession.create({
    user: user._id,
    ...(latest && { analysis: latest._id }),
    phase: 'practice',
    mode: 'adaptive',
    preset: 'hr',
    attemptNumber,
    questions: [],
    adaptive: {
      domain: 'hr',
      goal: 'practice',
      maxQuestions,
      targets: HR_SKILLS.map((s) => ({ skill: hrKey(s.id), name: s.name, importance: 'required', pStart: pOf.get(hrKey(s.id)) ?? HR.prior })),
      stopped: [],
      ...(comp && { company: comp }),
      timed: !!timed,
    },
    scoring: { status: 'running', total: 0, done: 0, startedAt: new Date() },
    config: { promptVersion: HR_PROMPT_VERSION },
  });
}

/** Choose the next HR question (or a guide card first), or end the session */
export async function appendNextHr(sessionId) {
  const session = await InterviewSession.findById(sessionId).lean();
  const ad = session.adaptive;
  const mains = session.questions.filter((q) => (q.kind || 'main') === 'main');
  if (mains.length >= ad.maxQuestions) return { ended: `You answered all ${ad.maxQuestions} questions of this session.` };

  const content = loadHrContent();
  const [analysis, snaps, past] = await Promise.all([
    session.analysis ? Analysis.findById(session.analysis).select('jdTitle results.jdSkill results.status results.importance').lean() : null,
    SkillMastery.find({ user: session.user, domain: 'hr' }).select('skill p confirmed practice evidence.score evidence.kind').lean(),
    Answer.find({ user: session.user, hrQuestionId: { $exists: true }, status: { $ne: 'not_reached' } }).select('hrQuestionId submittedAt').lean(),
  ]);
  const personalised = personalisedQuestions(analysis, { company: ad.company, content });
  const recent = new Map();
  for (const a of past) recent.set(a.hrQuestionId, Math.max(recent.get(a.hrQuestionId) ?? 0, new Date(a.submittedAt || 0).getTime()));
  const askedIds = new Set(session.questions.map((q) => q.hrQuestionId).filter(Boolean));
  const snap = new Map(snaps.map((s) => [s.skill, s]));

  const skills = HR_SKILLS.map((s) => {
    const k = hrKey(s.id);
    const sm = snap.get(k);
    return {
      skill: k,
      id: s.id,
      name: s.name,
      p: sm?.p ?? HR.prior,
      confirmed: !!sm?.confirmed,
      practice: sm?.practice || { answers: 0 },
      recent: (sm?.evidence || []).filter((e) => e.kind === 'main').slice(-3).map((e) => e.score),
      asked: mains.filter((q) => q.hrSkill === s.id).length,
      exhausted: !chooseHrQuestion({ skillId: s.id, standard: content.questions.questions, personalised, askedIds, recent, seed: 'probe' }),
    };
  });

  let pick = ad.hrForced ? skills.find((s) => s.skill === ad.hrForced && s.asked < HR.maxPerSkill && !s.exhausted) : null;
  if (!pick) pick = selectHrSkill({ skills, lastSkill: mains.at(-1) ? hrKey(mains.at(-1).hrSkill) : null });
  if (!pick) return { ended: 'No more questions for this session: every skill had its questions.' };

  // the guide card before the skill's first question in this session
  if (!ad.hrForced && pick.asked === 0) {
    const views = await LessonView.find({ user: session.user, kind: 'hr_card', skill: pick.skill }).select('session').lean();
    if (!views.some((v) => String(v.session) === String(sessionId))) {
      await InterviewSession.updateOne(
        { _id: sessionId, 'adaptive.pendingLesson': { $exists: false } },
        { $set: { 'adaptive.pendingLesson': { skill: pick.skill, name: pick.name, kind: 'hr_card', cardId: pick.id, refresher: views.length > 0, offeredAt: new Date() }, 'adaptive.hrForced': pick.skill } }
      );
      return { lessonPending: true };
    }
  }

  const q = chooseHrQuestion({ skillId: pick.id, standard: content.questions.questions, personalised, askedIds, recent, seed: `${sessionId}|${session.questions.length}` });
  const question = {
    index: session.questions.length,
    category: 'hr',
    skills: [pick.name],
    canonicalSkills: [pick.skill],
    skillSource: 'hr',
    difficulty: HR.level,
    timeLimitSec: ad.timed ? HR_TIME.timedSec : HR_TIME.untimedSec,
    ...(!ad.timed && { untimed: true }),
    text: q.text,
    reference: { answer: '', keyPoints: q.checkpoints.map((text, i) => ({ id: `c${i + 1}`, text })) },
    hrSkill: pick.id,
    hrQuestionId: q.id,
    ...(q.template && { template: { id: q.template.id, filledFrom: q.template.from, value: q.template.value } }),
    selection: { goal: 'practice', reason: reasonFor(pick, q), pBefore: pick.p },
  };
  await InterviewSession.updateOne(
    { _id: sessionId, 'questions.index': { $ne: question.index } },
    { $push: { questions: question }, $unset: { 'adaptive.hrForced': 1 } }
  );
  return { appended: question };
}

function reasonFor(pick, q) {
  const personal = q.template ? ' It uses your analysis' + (q.template.from === 'company' ? ' and the company you named' : '') + '.' : '';
  if (HR_PRACTICE_ONLY) {
    if (!pick.practice?.answers) return `${pick.name}: you haven't practised this yet.${personal}`;
    return `${pick.name}: your recent answers here were your lowest (average ${Math.round(pick.recent.reduce((t, x) => t + x, 0) / pick.recent.length)}).${personal}`;
  }
  return `${pick.name} is your weakest HR skill right now (estimated ${Math.round(pick.p * 100)} %).${personal}`;
}

/** Score one HR answer (prompt hr1) and store a new AnswerEvaluation version. The text was redacted when saved. */
export async function evaluateHrAnswer(answerDoc, question) {
  const latest = await AnswerEvaluation.findOne({ answer: answerDoc._id }).sort({ version: -1 }).select('version').lean();
  const checkpoints = (question.reference?.keyPoints || []).map((k) => ({ id: k.id, text: k.text }));
  const base = {
    answer: answerDoc._id,
    session: answerDoc.session,
    user: answerDoc.user,
    questionIndex: answerDoc.questionIndex,
    version: (latest?.version || 0) + 1,
    timedOut: answerDoc.status === 'timed_out',
  };
  const text = (answerDoc.text || '').trim();
  const autoReason = answerDoc.status === 'skipped' ? 'skipped' : answerDoc.status === 'not_reached' ? 'not reached' : !text ? 'empty answer' : null;
  let result;
  if (autoReason) {
    result = {
      method: 'auto',
      autoReason,
      rubric: HR_PROMPT_VERSION,
      keyPointsUsed: checkpoints,
      keyPoints: checkpoints.map((k) => ({ ...k, label: 'missing', votes: { covered: 0, partial: 0, missing: 0 }, unresolved: false, evidence: [] })),
      score: 0,
      scoreMin: 0,
      scoreMax: 0,
      uncertain: false,
      uncertainReasons: [],
      confidence: { value: 1, abSpread: 0, kpDisagreementAB: 0, thirdRun: false },
      feedback: { strengths: [], improvements: [] },
      nextStep: 'Have a go next time: even a short honest answer gets useful feedback.',
      config: { promptVersion: HR_PROMPT_VERSION },
    };
  } else {
    const band = HR_SKILLS.find((s) => s.id === question.hrSkill)?.band || [80, 220];
    result = await scoreHr({ question: { text: question.text, skillName: skillName(question.hrSkill) }, checkpoints, band, answer: answerDoc.text, seedKey: String(answerDoc._id) });
    const fb = hrFeedback({ keyPoints: result.keyPoints, dimensions: result.dimensions, genericSpans: result.genericSpans, ai: result.feedback.ai });
    result.feedback = { strengths: fb.strengths, improvements: fb.improvements, ai: fb.ai };
    result.nextStep = withoutFigures(fb.nextStep);
    result.concernSpans = (result.concernSpans || []).map((c) => ({ ...c, explanation: withoutFigures(c.explanation) }));
  }
  const evaluation = await AnswerEvaluation.create({ ...base, ...result });
  await Answer.updateOne(
    { _id: answerDoc._id },
    { $set: { evaluation: evaluation._id, score: evaluation.score, scoreMin: evaluation.scoreMin, scoreMax: evaluation.scoreMax, uncertain: evaluation.uncertain, scoreConfidence: evaluation.confidence?.value } }
  );
  return evaluation;
}

async function card(sessionId, questionIndex) {
  const answer = await Answer.findOne({ session: sessionId, questionIndex });
  const evaluation = answer?.evaluation ? await AnswerEvaluation.findById(answer.evaluation).select('-runs.raw').lean() : null;
  return { answer, evaluation };
}

/** HR mastery of one skill (stored snapshot), for the change shown after an answer */
async function hrSnap(userId, skill) {
  return SkillMastery.findOne({ user: userId, skill }).select('p range practice practiceOnly').lean();
}

/**
 * Job step after an HR answer: score it, recompute HR mastery, show the feedback; then offer the second attempt
 * (main answers with text, D6) or choose the next question / end.
 * @returns { cards, masteryChange, ended, retryOffered: false, feedbackFirst }
 */
export async function advanceHr(sessionId) {
  const session = await InterviewSession.findById(sessionId).select('+questions.reference').lean();
  const unscored = await Answer.find({ session: sessionId, evaluation: { $exists: false } }).sort({ questionIndex: 1 });
  let last = null;
  const before = new Map();
  for (const a of unscored) {
    const q = session.questions[a.questionIndex];
    if (!before.has(q.canonicalSkills[0])) before.set(q.canonicalSkills[0], await hrSnap(session.user, q.canonicalSkills[0]));
    last = { answer: a, evaluation: await evaluateHrAnswer(a, q), question: q };
  }
  await InterviewSession.updateOne(
    { _id: sessionId },
    { $set: { 'scoring.done': await Answer.countDocuments({ session: sessionId, evaluation: { $exists: true } }), 'scoring.total': session.questions.length } }
  );
  await recomputeMastery(session.user, { domains: ['hr'] });
  if (!last) return finish(session, [], []);

  const cards = [];
  if (last.question.kind === 'retry') cards.push(await card(sessionId, last.question.parentIndex));
  cards.push({ answer: last.answer, evaluation: last.evaluation });
  await Answer.updateMany({ _id: { $in: cards.map((c) => c.answer._id) }, feedbackShownAt: { $exists: false } }, { $set: { feedbackShownAt: new Date() } });

  const skill = last.question.canonicalSkills[0];
  const after = await hrSnap(session.user, skill);
  const b = before.get(skill);
  const masteryChange = [{ skill, name: last.question.skills[0], before: b?.p ?? HR.prior, after: after?.p ?? HR.prior, range: after?.range, practiceOnly: HR_PRACTICE_ONLY, practice: after?.practice }];

  const offer =
    (last.question.kind || 'main') === 'main' && ['answered', 'timed_out'].includes(last.answer.status) && (last.answer.text || '').trim()
      ? { parentIndex: last.question.index, hint: last.evaluation.nextStep, hintSource: 'feedback', feedbackFirst: true, offeredAt: new Date() }
      : null;
  if (offer) {
    await InterviewSession.updateOne({ _id: sessionId }, { $set: { 'adaptive.pendingRetry': offer } });
    return { cards, masteryChange, ended: null, retryOffered: false, feedbackFirst: true };
  }
  return finish(session, cards, masteryChange);
}

async function finish(session, cards, masteryChange) {
  const next = await appendNextHr(session._id);
  if (next.ended) {
    await InterviewSession.updateOne(
      { _id: session._id, status: 'in_progress' },
      { $set: { status: 'completed', completedAt: new Date(), 'adaptive.endReason': next.ended, 'scoring.status': 'done', 'scoring.finishedAt': new Date() } }
    );
  }
  return { cards, masteryChange, ended: next.ended || null, retryOffered: false };
}

/**
 * The student answered "Try again using the feedback".
 * accept -> append the retry (same question and checkpoints; the next step shown as its hint); returns null.
 * decline -> choose the next question or end; returns the step result (no new feedback: it was already shown).
 */
export async function resolveHrRetry(sessionId, accept) {
  const session = await InterviewSession.findById(sessionId).select('+questions.reference').lean();
  const pr = session.adaptive?.pendingRetry;
  if (!pr) return null;
  if (accept) {
    const parent = session.questions[pr.parentIndex];
    const { shownAt, selection, ...rest } = parent;
    const retry = {
      ...rest,
      index: session.questions.length,
      kind: 'retry',
      parentIndex: parent.index,
      hint: { text: pr.hint, source: 'feedback' },
      selection: { goal: 'practice', reason: 'Second attempt at the same question, using the feedback. Your first answer is below: improve or rewrite it. A second attempt counts as weaker evidence than a first one.', pBefore: selection?.pBefore },
    };
    await InterviewSession.updateOne(
      { _id: sessionId, 'adaptive.pendingRetry': { $exists: true }, 'questions.index': { $ne: retry.index } },
      { $push: { questions: retry }, $unset: { 'adaptive.pendingRetry': 1 } }
    );
    return null;
  }
  await InterviewSession.updateOne({ _id: sessionId }, { $unset: { 'adaptive.pendingRetry': 1 } });
  return finish(session, [], []);
}

/** The student closed the guide card: read it ('continue'), or skipped a refresher ('skip') */
export async function closeHrCard(session, action) {
  const pl = session.adaptive?.pendingLesson;
  if (!pl || pl.kind !== 'hr_card') return null;
  if (action !== 'skip' || !pl.refresher) action = 'continue';
  const content = loadHrContent();
  const c = content.cards.get(pl.cardId);
  const now = new Date();
  await LessonView.create({
    user: session.user,
    session: session._id,
    skill: pl.skill,
    kind: 'hr_card',
    cardId: pl.cardId,
    cardHash: c ? contentHash(c) : undefined,
    shownAt: pl.offeredAt || now,
    closedAt: now,
    action,
    learn: action === 'continue',
  });
  await InterviewSession.updateOne({ _id: session._id, 'adaptive.pendingLesson': { $exists: true } }, { $unset: { 'adaptive.pendingLesson': 1 } });
  return { action };
}

/** What the student sees of a waiting guide card */
export function hrCardPending(pl) {
  const content = loadHrContent();
  const c = content.cards.get(pl.cardId);
  return {
    kind: 'hr_card',
    refresher: !!pl.refresher,
    skill: pl.skill,
    name: pl.name,
    card: hrCardView(pl.cardId, content),
    draft: !isApproved(c),
  };
}

