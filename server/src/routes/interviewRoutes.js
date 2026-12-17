import { Router } from 'express';
import { protect } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { aiLimiter } from '../middleware/security.js';
import { takeDemoAnswer, DEMO } from '../services/demo.js';
import {
  startInterview,
  getCurrent,
  submitAnswer,
  abandonInterview,
  listInterviews,
  getInterview,
  getResults,
  showReference,
  answerRetryOffer,
  answerLesson,
  notLearnedYet,
} from '../controllers/interviewController.js';

const router = Router();
router.use(protect);

// demo visitors: at most DEMO.answersPerDay answers per IP per day (each costs 2–3 lite AI calls)
const demoAnswerLimit = asyncHandler(async (req, res, next) => {
  if (!req.user.isDemo || req.body.action === 'timeout') return next();
  if (await takeDemoAnswer(req.ip)) return next();
  res.status(429).json({ message: `The demo allows ${DEMO.answersPerDay} answers per day. Thanks for trying it! Come back tomorrow, or watch the demo video.` });
});

router.post('/', aiLimiter, asyncHandler(startInterview));
router.get('/', asyncHandler(listInterviews));
router.get('/:id', asyncHandler(getInterview));
router.get('/:id/current', asyncHandler(getCurrent));
router.post('/:id/answer', aiLimiter, demoAnswerLimit, asyncHandler(submitAnswer));
router.post('/:id/retry', asyncHandler(answerRetryOffer)); // Phase 4: practice hint + second attempt
router.post('/:id/lesson', asyncHandler(answerLesson)); // Phase 8: read the lesson -> continue / check me
router.post('/:id/not-learned', asyncHandler(notLearnedYet)); // Phase 8: "I haven't learned this yet"
router.post('/:id/abandon', asyncHandler(abandonInterview));
router.get('/:id/results', asyncHandler(getResults));
router.post('/:id/answers/:index/reference', asyncHandler(showReference));

export default router;
