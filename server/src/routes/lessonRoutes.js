// Phase 8: lessons outside a session ("Open the lesson" on a skill row). Practice-only skills (Phase 10 study arm)
// have no lessons, so a student cannot read one there either. Never writes a lesson (no AI call).
import { Router } from 'express';
import { protect } from '../middleware/auth.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import Lesson, { USABLE_STATUSES } from '../models/Lesson.js';
import LessonView from '../models/LessonView.js';
import { canonicalSkill } from '../services/skillNames.js';
import { lessonView } from '../services/teach/lessonWriter.js';
import { visibleLinks } from '../services/teach/links.js';
import { storedArm } from '../services/teach/study.js';

const router = Router();
router.use(protect);

const usable = { status: { $in: USABLE_STATUSES } };

// GET /api/lessons — which of these skills have a lesson the student may open: ?skills=a,b,c
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const skills = String(req.query.skills || '').split(',').map(canonicalSkill).filter(Boolean).slice(0, 50);
    const found = await Lesson.find({ skill: { $in: skills }, ...usable }).select('skill').lean();
    const open = [];
    for (const l of found) if ((await storedArm(req.user, l.skill)) === 'teach_first') open.push(l.skill);
    res.json({ skills: open });
  })
);

// GET /api/lessons/:skill
router.get(
  '/:skill',
  asyncHandler(async (req, res) => {
    const skill = canonicalSkill(req.params.skill);
    const lesson = await Lesson.findOne({ skill, ...usable }).lean();
    if (!lesson || (await storedArm(req.user, skill)) !== 'teach_first') return res.status(404).json({ message: 'No lesson for this skill yet.' });
    // opened from the skills list: recorded, but no learning step (it is not part of a practice sequence)
    await LessonView.create({ user: req.user._id, skill, lesson: lesson._id, lessonVersion: lesson.version, kind: 'lesson', source: 'skill_row', shownAt: new Date(), learn: false });
    res.json({ lesson: lessonView(lesson, { visible: (l) => visibleLinks(l) }) });
  })
);

export default router;
