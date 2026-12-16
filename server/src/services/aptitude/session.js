// Phase 7 (D3): aptitude sessions. Pure code at runtime (no AI, no job queue): each answer is recorded, aptitude
// mastery recomputed (a few ms), and the next question chosen, all inside the request.
// Every response is built here EXPLICITLY: the right option, the worked solution and the mistake reasons are only
// included for questions that have been answered (test: aptitude.api.test.js).
import crypto from 'node:crypto';
import mongoose from 'mongoose';
import AptitudeSession from '../../models/AptitudeSession.js';
import SkillMastery from '../../models/SkillMastery.js';
import { storeSnapshots } from '../mastery/masteryService.js';
import { aptitudeSnapshots } from './mastery.js';
import { chooseNext } from './engine.js';
import { templatesFor } from './templates/index.js';
import { cardView } from './cards.js';
import { aptitudeSkills, roundSummary } from '../journey.js';
import { APTITUDE, APTITUDE_TOPICS, aptitudeKey } from '../../config/domains.js';

export const LENGTHS = [5, 10, 15];
export const TIME_LIMIT = { easy: 60, medium: 90, hard: 120 }; // seconds, only when the timer is on
export const TIMER_GRACE_SEC = 5;

const httpError = (status, message, extra = {}) => Object.assign(new Error(message), { status, ...extra });
const topicName = (id) => APTITUDE_TOPICS.find((t) => t.id === id)?.name || id;

async function snapshots(userId) {
  return SkillMastery.find({ user: userId, domain: 'aptitude' }).select('skill domain p range status answers evidence prior confirmed').lean();
}

/**
 * Speed (Atlas is a network round trip away): load ALL of the student's aptitude sessions once, compute mastery in
 * memory from them (pure code), and write the session + snapshots in parallel at the end. Same result as
 * recomputeMastery(user, { domains: ['aptitude'] }), which reads the same sessions back from the database.
 */
const allSessions = (userId) => AptitudeSession.find({ user: userId }).sort({ createdAt: 1 });
const computeSnaps = (userId, sessions) => aptitudeSnapshots(userId, sessions.map((s) => s.toObject()));

/** All 8 topics with their current estimate (unpractised = the prior) */
function topicStates(snaps) {
  const byKey = new Map(snaps.map((s) => [s.skill, s]));
  return APTITUDE_TOPICS.map((t) => {
    const s = byKey.get(aptitudeKey(t.id));
    return { id: t.id, name: t.name, p: s ? s.p : APTITUDE.prior, range: s?.range || null, status: s ? s.status : 'not_yet', answers: s?.answers || 0 };
  });
}

/** The aptitude round's value + range (same as the Journey card) */
function roundOf(userId, snaps) {
  const r = roundSummary(aptitudeSkills(snaps, APTITUDE.prior), { seed: `${userId}|round|aptitude`, domain: 'aptitude' });
  return { value: r.value, low: r.range.low, high: r.range.high };
}

/** Pick and render the next question (or finish the session) */
function addNext(session, snaps) {
  const asked = session.questions.map((q) => ({ topic: q.topic, level: q.level, correct: q.correct, answered: q.chosenIndex != null || q.timedOut }));
  const pick = chooseNext({ topics: topicStates(snaps), asked, length: session.settings.length, focus: session.settings.focus });
  if (pick.done) return pick;
  const candidates = templatesFor(pick.topic, pick.level);
  const t = candidates[crypto.randomInt(candidates.length)];
  const seed = crypto.randomInt(1e9);
  const q = t.generate(seed);
  session.questions.push({
    index: session.questions.length,
    topic: pick.topic,
    level: pick.level,
    templateId: t.id,
    templateVersion: t.version,
    seed,
    stem: q.stem,
    options: q.options,
    unit: q.unit,
    correctIndex: q.correctIndex,
    solutionSteps: q.solutionSteps,
    distractorReasons: q.distractorReasons.map((r) => r ?? ''),
    card: pick.card,
    reason: pick.reason,
    predictedSuccess: pick.predictedSuccess,
    timeLimitSec: session.settings.timer ? TIME_LIMIT[pick.level] : undefined,
  });
  return pick;
}

async function complete(session, snaps, { early = false } = {}) {
  session.status = 'completed';
  session.endedEarly = early;
  session.completedAt = new Date();
  session.readinessAfter = roundOf(String(session.user), snaps);
}

// ---------------- views (never include answers for unanswered questions) ----------------

const isAnswered = (q) => q.chosenIndex != null || q.timedOut;

/** Timed sessions: a question that comes with a card waits until the student closes the card (the clock starts then) */
const waitsForCard = (session, q) => !!(session.settings.timer && q.card && !q.shownAt && !isAnswered(q));

function questionView(session, q, now = new Date()) {
  if (waitsForCard(session, q)) {
    // the question itself is not sent yet, so it cannot be read while the card is open and the clock is stopped
    return { index: q.index, number: q.index + 1, total: session.settings.length, topic: q.topic, topicName: topicName(q.topic), level: q.level, card: cardView(q.topic), cardFirst: q.card, reason: q.reason, timeLimitSec: q.timeLimitSec || null, waitingForCard: true };
  }
  const view = {
    index: q.index,
    number: q.index + 1,
    total: session.settings.length,
    topic: q.topic,
    topicName: topicName(q.topic),
    level: q.level,
    stem: q.stem,
    options: q.options,
    card: cardView(q.topic),
    cardFirst: q.card,
    reason: q.reason,
    timeLimitSec: q.timeLimitSec || null,
    secondsLeft: q.timeLimitSec && q.shownAt ? Math.max(0, Math.round(q.timeLimitSec - (now - q.shownAt) / 1000)) : q.timeLimitSec || null,
  };
  if (isAnswered(q)) Object.assign(view, answerView(q));
  return view;
}

function answerView(q) {
  return {
    answered: true,
    chosenIndex: q.chosenIndex ?? null,
    correct: !!q.correct,
    timedOut: !!q.timedOut,
    correctIndex: q.correctIndex,
    solutionSteps: q.solutionSteps,
    mistake: (q.chosenIndex != null && q.distractorReasons?.[q.chosenIndex]) || null,
    change: q.pAfter != null ? { topic: q.topic, name: topicName(q.topic), before: q.pBefore, after: q.pAfter, range: q.rangeAfter } : null,
  };
}

/** Results (layout from docs/design/aptitude-results.html); numbers honest, words encouraging */
export function resultsView(session, snaps) {
  const answered = session.questions.filter(isAnswered);
  const correct = answered.filter((q) => q.correct).length;
  const topics = topicStates(snaps).sort((a, b) => (b.answers > 0) - (a.answers > 0) || b.p - a.p);
  const practised = topics.filter((t) => t.answers > 0);
  const sessionTopics = new Set(answered.map((q) => q.topic));
  const masteredNow = practised.filter((t) => t.status === 'mastered' && sessionTopics.has(t.id) && answered.some((q) => q.topic === t.id && q.pAfter >= 0.95));
  const open = practised.filter((t) => t.status !== 'mastered').sort((a, b) => a.p - b.p);
  const untouched = topics.filter((t) => !t.answers);
  const practiseNext = [...open, ...untouched].slice(0, 2);
  const strongest = practised.slice(0, 2);
  const before = session.readinessBefore?.value;
  const after = session.readinessAfter?.value;
  const pc = (x) => `${Math.round(x * 100)}%`;
  const headline = !answered.length ? 'No answers in this session.' : correct / answered.length >= 0.8 ? 'Great session' : correct / answered.length >= 0.5 ? 'Good session' : 'Every session counts';
  let message = '';
  if (before != null && after != null && answered.length) {
    const d = Math.round(after * 100) - Math.round(before * 100);
    message = d > 0 ? `Your aptitude readiness went from ${pc(before)} to ${pc(after)}.` : d === 0 ? `Your aptitude readiness stayed at ${pc(after)}.` : `Your aptitude readiness is ${pc(after)} (it was ${pc(before)}): some tricky questions today, and the worked solutions are the quickest way back.`;
    const focus = practiseNext[0];
    if (focus?.answers) {
      const up = answered.filter((q) => q.topic === focus.id);
      const rose = up.length && up.at(-1).pAfter > up[0].pBefore;
      message += rose ? ` ${focus.name} is improving: one more focused session will help most.` : ` ${focus.name} needs another look: start with its topic card next time.`;
    }
  }
  return {
    answered: answered.length,
    correct,
    total: session.settings.length,
    endedEarly: !!session.endedEarly,
    headline,
    message,
    readinessBefore: session.readinessBefore,
    readinessAfter: session.readinessAfter,
    mastered: masteredNow.map(({ id, name, p, range }) => ({ id, name, p, range })),
    topics,
    practiseNext: practiseNext.map(({ id, name, p, range, answers }) => ({ id, name, p, range, answers })),
    strongest: strongest.map(({ id, name, p }) => ({ id, name, p })),
    questions: answered.map((q) => ({ number: q.index + 1, topicName: topicName(q.topic), level: q.level, stem: q.stem, options: q.options, ...answerView(q) })),
  };
}

export function summaryView(s) {
  const answered = s.questions.filter(isAnswered);
  return {
    _id: s._id,
    status: s.status,
    createdAt: s.createdAt,
    completedAt: s.completedAt,
    total: s.settings.length,
    answered: answered.length,
    correct: answered.filter((q) => q.correct).length,
    focus: s.settings.focus,
    topics: [...new Set(answered.map((q) => topicName(q.topic)))],
  };
}

// ---------------- actions ----------------

export async function startSession(userId, { length = 15, timer = false, focus = null } = {}) {
  if (!LENGTHS.includes(Number(length))) throw httpError(400, `Length must be one of ${LENGTHS.join(', ')}`);
  if (focus && !APTITUDE_TOPICS.some((t) => t.id === focus)) throw httpError(400, 'Unknown topic');
  const sessions = await allSessions(userId);
  const existing = sessions.find((s) => s.status === 'in_progress');
  if (existing) throw httpError(409, 'You already have an aptitude session in progress.', { sessionId: existing._id });
  const snaps = computeSnaps(userId, sessions);
  const focusTopic = focus ? topicStates(snaps).find((t) => t.id === focus) : null;
  if (focusTopic?.status === 'mastered') throw httpError(400, `${focusTopic.name} is already mastered. Pick another topic, or let us choose.`);
  const session = new AptitudeSession({ user: userId, settings: { length: Number(length), timer: !!timer, focus: focus || null } });
  session.readinessBefore = roundOf(String(userId), snaps);
  const pick = addNext(session, snaps);
  if (pick.done) throw httpError(400, 'Every aptitude topic is already mastered. Well done!');
  try {
    await Promise.all([session.save(), storeSnapshots(userId, ['aptitude'], snaps)]);
  } catch (e) {
    if (e.code === 11000) throw httpError(409, 'You already have an aptitude session in progress.');
    throw e;
  }
  return session;
}

async function load(userId, id) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Session not found');
  const s = await AptitudeSession.findOne({ _id: id, user: userId });
  if (!s) throw httpError(404, 'Session not found');
  return s;
}

/** The session as the client sees it; showing a question starts its timer */
export async function getSessionView(userId, id) {
  const session = await load(userId, id);
  if (session.status === 'completed') return { _id: session._id, status: session.status, settings: session.settings, results: resultsView(session, await snapshots(userId)) };
  const q = session.questions.find((x) => !isAnswered(x));
  if (q && !q.shownAt && !waitsForCard(session, q)) {
    q.shownAt = new Date();
    await session.save();
  }
  return { _id: session._id, status: session.status, settings: session.settings, answeredCount: session.questions.filter(isAnswered).length, current: q ? questionView(session, q) : null };
}

/** Timed sessions: the student closed the topic card -> show the question and start its clock */
export async function startQuestion(userId, id, { index } = {}) {
  const session = await load(userId, id);
  if (session.status !== 'in_progress') throw httpError(409, 'This session has ended.');
  const q = session.questions.find((x) => !isAnswered(x));
  if (!q || q.index !== Number(index)) throw httpError(409, 'That question was already answered.');
  if (!q.shownAt) {
    q.shownAt = new Date();
    await session.save();
  }
  return { _id: session._id, status: session.status, settings: session.settings, answeredCount: session.questions.filter(isAnswered).length, current: questionView(session, q) };
}

/**
 * Record one answer. body: { index, choice } or { index, timeout: true }; simplerShown = the student opened
 * "Explain it another way" on this question. Returns the feedback (right option, worked solution, mastery change).
 */
export async function answerQuestion(userId, id, { index, choice, timeout = false, simplerShown = false, ms } = {}) {
  if (!mongoose.isValidObjectId(id)) throw httpError(404, 'Session not found');
  const sessions = await allSessions(userId);
  const session = sessions.find((s) => String(s._id) === String(id));
  if (!session) throw httpError(404, 'Session not found');
  if (session.status !== 'in_progress') throw httpError(409, 'This session has ended.');
  const q = session.questions.find((x) => !isAnswered(x));
  if (!q || q.index !== Number(index)) throw httpError(409, 'That question was already answered.');
  if (waitsForCard(session, q)) throw httpError(409, 'Close the topic card to start the question first.');
  const now = new Date();
  const overTime = q.timeLimitSec && q.shownAt && now - q.shownAt > (q.timeLimitSec + TIMER_GRACE_SEC) * 1000;
  if (timeout || overTime) {
    q.timedOut = true; // counts as wrong, at half weight
    q.correct = false;
  } else {
    const c = Number(choice);
    if (!Number.isInteger(c) || c < 0 || c >= q.options.length) throw httpError(400, 'Choose one of the options.');
    q.chosenIndex = c;
    q.correct = c === q.correctIndex;
  }
  q.simplerShown = !!simplerShown || q.simplerShown;
  q.answeredAt = now;
  q.ms = Number.isFinite(Number(ms)) ? Math.max(0, Math.round(Number(ms))) : q.shownAt ? now - q.shownAt : undefined;
  const key = aptitudeKey(q.topic);
  // mastery before this answer = the estimate the student last saw (without this answer)
  const answer = { chosenIndex: q.chosenIndex, correct: q.correct, timedOut: q.timedOut, answeredAt: q.answeredAt };
  Object.assign(q, { chosenIndex: undefined, correct: undefined, timedOut: false, answeredAt: undefined });
  q.pBefore = computeSnaps(userId, sessions).find((s) => s.skill === key)?.p ?? APTITUDE.prior;
  Object.assign(q, answer);

  const snaps = computeSnaps(userId, sessions);
  const mine = snaps.find((s) => s.skill === key);
  q.pAfter = mine?.p;
  q.rangeAfter = mine?.range;
  const pick = addNext(session, snaps);
  if (pick.done) await complete(session, snaps);
  await Promise.all([session.save(), storeSnapshots(userId, ['aptitude'], snaps)]);
  return { ...answerView(q), index: q.index, status: mine?.status, done: session.status === 'completed', doneWhy: pick.done ? pick.why : null };
}

/** "End session": the unanswered (pending) question is dropped; results show what was answered */
export async function endSession(userId, id) {
  const session = await load(userId, id);
  if (session.status !== 'in_progress') return session;
  session.questions = session.questions.filter(isAnswered);
  await complete(session, await snapshots(userId), { early: session.questions.length < session.settings.length });
  await session.save();
  return session;
}

export async function listSessions(userId) {
  const list = await AptitudeSession.find({ user: userId }).sort({ createdAt: -1 }).limit(50).lean();
  return list.map(summaryView);
}
