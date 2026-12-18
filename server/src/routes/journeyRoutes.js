// Phase 7 (C4): GET /api/journey — the Placement Journey (rounds, readiness, practise next, recent wins).
import { Router } from 'express';
import { protect } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import Analysis from '../models/Analysis.js';
import SkillMastery from '../models/SkillMastery.js';
import { recomputeMastery } from '../services/mastery/masteryService.js';
import { buildJourney } from '../services/journey.js';
import { hrOpen } from '../services/hr/session.js';

// Mastery estimates became more careful on this date (Phase 7: odds cap for AI-scored answers). Students who
// had technical mastery before it see a one-time note on the Journey page.
export const MASTERY_MODEL_CHANGED_AT = new Date('2026-12-15T00:00:00Z');

const router = Router();
router.use(protect);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const userId = req.user._id;
    try {
      await recomputeMastery(userId); // no generation calls; embeddings are cached
    } catch (e) {
      console.warn('[journey] recompute failed, showing stored mastery:', e.message);
    }
    const [analysis, analysesCount, snapshots] = await Promise.all([
      Analysis.findOne({ user: userId }).sort({ createdAt: -1 }).select('jdTitle matchScore createdAt results.jdSkill results.canonical results.importance results.status').lean(),
      Analysis.countDocuments({ user: userId }),
      SkillMastery.find({ user: userId }).select('-params').lean(),
    ]);
    const journey = buildJourney({ userId: String(userId), analysis, analysesCount, snapshots, hrEnabled: hrOpen() });
    const hadTechnicalBefore = !req.user.isDemo && new Date(req.user.createdAt) < MASTERY_MODEL_CHANGED_AT && snapshots.some((s) => (s.domain || 'technical') === 'technical' && s.answers > 0);
    res.json({ ...journey, jdTitle: analysis?.jdTitle, carefulNote: hadTechnicalBefore });
  })
);

export default router;
