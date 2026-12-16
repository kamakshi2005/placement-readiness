// Phase 7 (D3): /api/aptitude — topics, sessions, answers. Pure code (no AI calls).
import { Router } from 'express';
import { protect } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { APTITUDE_TOPICS } from '../config/domains.js';
import { cardView } from '../services/aptitude/cards.js';
import { DEMO, takeDemoAnswer } from '../services/demo.js';
import { startSession, getSessionView, startQuestion, answerQuestion, endSession, listSessions, summaryView, LENGTHS, TIME_LIMIT } from '../services/aptitude/session.js';
import AptitudeSession from '../models/AptitudeSession.js';

const router = Router();
router.use(protect);

const send = (fn) =>
  asyncHandler(async (req, res) => {
    try {
      res.json(await fn(req, res));
    } catch (e) {
      if (!e.status) throw e;
      res.status(e.status).json({ message: e.message, ...(e.sessionId ? { sessionId: e.sessionId } : {}) });
    }
  });

// demo visitors: aptitude answers need no AI, so the limit is generous (abuse guard only)
const demoLimit = asyncHandler(async (req, res, next) => {
  if (!req.user.isDemo || req.body.timeout) return next();
  if (await takeDemoAnswer(req.ip, 'aptitude')) return next();
  res.status(429).json({ message: `The demo allows ${DEMO.aptitudeAnswersPerDay} aptitude answers per day. Thanks for trying it!` });
});

router.get('/topics', send(async () => ({ topics: APTITUDE_TOPICS.map((t) => ({ ...t, draft: cardView(t.id).draft })), lengths: LENGTHS, timeLimits: TIME_LIMIT })));
router.get('/topics/:topic/card', send(async (req) => {
  const card = cardView(req.params.topic);
  if (!card) throw Object.assign(new Error('Unknown topic'), { status: 404 });
  return { card };
}));
router.get('/sessions', send(async (req) => ({ sessions: await listSessions(req.user._id) })));
router.get('/sessions/current', send(async (req) => {
  const s = await AptitudeSession.findOne({ user: req.user._id, status: 'in_progress' }).lean();
  return { session: s ? summaryView(s) : null };
}));
router.post('/sessions', send(async (req, res) => {
  const s = await startSession(req.user._id, req.body || {});
  res.status(201);
  return { _id: s._id };
}));
router.get('/sessions/:id', send(async (req) => getSessionView(req.user._id, req.params.id)));
router.post('/sessions/:id/start', send(async (req) => startQuestion(req.user._id, req.params.id, req.body || {})));
router.post('/sessions/:id/answer', demoLimit, send(async (req) => answerQuestion(req.user._id, req.params.id, req.body || {})));
router.post('/sessions/:id/end', send(async (req) => {
  const s = await endSession(req.user._id, req.params.id);
  return { _id: s._id, status: s.status };
}));

export default router;
