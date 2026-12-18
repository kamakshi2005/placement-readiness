// Phase 9: HR round helpers. Sessions themselves go through /api/interviews (mode 'hr').
//   GET /api/hr/status        is the round open, practice only, session lengths, which skills have a guide card
//   GET /api/hr/cards/:id     a guide card opened from History (recorded as a view: it counts as "seen" for the
//                             refresher rule, but has no learning step)
//   GET /api/hr/admin         admin: answer counts and mean scores per question (never the answer texts, plan §7)
import { Router } from 'express';
import { protect, requireRole } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import Answer from '../models/Answer.js';
import LessonView from '../models/LessonView.js';
import { HR, HR_SKILLS, hrKey } from '../config/domains.js';
import { HR_PRACTICE_ONLY, HR_EVAL } from '../config/reliability.js';
import { hrOpen } from '../services/hr/session.js';
import { loadHrContent, hrCardView, contentHash, isApproved } from '../services/hr/content.js';

const router = Router();
router.use(protect);

router.get(
  '/status',
  asyncHandler(async (req, res) => {
    res.json({
      open: hrOpen(),
      practiceOnly: HR_PRACTICE_ONLY,
      sessionLengths: HR.sessionLengths,
      timedSec: 180,
      skills: HR_SKILLS.map((s) => ({ id: s.id, name: s.name })),
    });
  })
);

router.get(
  '/cards/:id',
  asyncHandler(async (req, res) => {
    if (!hrOpen()) return res.status(403).json({ message: 'HR practice opens after its guide cards have been reviewed.' });
    const content = loadHrContent();
    const c = content.cards.get(req.params.id);
    if (!c) return res.status(404).json({ message: 'Guide not found' });
    const now = new Date();
    await LessonView.create({ user: req.user._id, skill: hrKey(c.id), kind: 'hr_card', cardId: c.id, cardHash: contentHash(c), source: 'skill_row', shownAt: now, closedAt: now, action: 'closed', learn: false });
    res.json({ card: hrCardView(c.id, content), draft: !isApproved(c), name: HR_SKILLS.find((s) => s.id === c.id)?.name });
  })
);

router.get(
  '/admin',
  requireRole('admin'),
  asyncHandler(async (req, res) => {
    const rows = await Answer.aggregate([
      { $match: { hrQuestionId: { $exists: true }, kind: 'main', status: { $ne: 'not_reached' } } },
      { $group: { _id: { q: '$hrQuestionId', skill: '$hrSkill' }, answers: { $sum: 1 }, scored: { $sum: { $cond: [{ $ifNull: ['$score', false] }, 1, 0] } }, mean: { $avg: '$score' } } },
      { $sort: { '_id.skill': 1, '_id.q': 1 } },
    ]);
    // template questions are grouped by template (their ids contain the student's skill / role / company)
    const byKey = new Map();
    for (const r of rows) {
      const key = r._id.q.includes(':') ? `${r._id.q.split(':')[0]} (template)` : r._id.q;
      const cur = byKey.get(key) || { question: key, skill: r._id.skill, answers: 0, sum: 0, scored: 0 };
      cur.answers += r.answers;
      cur.scored += r.scored;
      cur.sum += (r.mean ?? 0) * r.scored;
      byKey.set(key, cur);
    }
    res.json({
      open: hrOpen(),
      practiceOnly: HR_PRACTICE_ONLY,
      eval: HR_EVAL,
      questions: [...byKey.values()].map(({ sum, ...r }) => ({ ...r, mean: r.scored ? Math.round(sum / r.scored) : null })),
    });
  })
);

export default router;
