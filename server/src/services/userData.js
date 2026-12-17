// Phase 6: "Delete my data" (and the demo clean-up). Removes a user's analyses, interviews, answers,
// evaluations, mastery snapshots and jobs; optionally the account itself. Item-bank statistics are then
// recomputed from the remaining answers, so the bank's numbers never contain deleted answers.
import mongoose from 'mongoose';
import User from '../models/User.js';
import Analysis from '../models/Analysis.js';
import InterviewSession from '../models/InterviewSession.js';
import Answer from '../models/Answer.js';
import AnswerEvaluation from '../models/AnswerEvaluation.js';
import SkillMastery from '../models/SkillMastery.js';
import Item from '../models/Item.js';
import Job from '../models/Job.js';
import AptitudeSession from '../models/AptitudeSession.js';
import LessonView from '../models/LessonView.js';
import StudyAssignment from '../models/StudyAssignment.js';

/** Answers that count towards item statistics: unaided main answers that were reached and scored */
const COUNTED = { kind: { $in: ['main', null] }, hinted: { $ne: true }, status: { $ne: 'not_reached' }, score: { $type: 'number' } };

/** Recompute n / sum / sum of squares of the given items from the answers that remain */
export async function recomputeItemStats(itemIds) {
  const ids = [...new Set(itemIds.map(String))].map((x) => new mongoose.Types.ObjectId(x));
  if (!ids.length) return 0;
  const rows = await Answer.aggregate([
    { $match: { itemId: { $in: ids }, ...COUNTED } },
    { $group: { _id: '$itemId', n: { $sum: 1 }, sum: { $sum: '$score' }, sumSq: { $sum: { $multiply: ['$score', '$score'] } } } },
  ]);
  const byId = new Map(rows.map((r) => [String(r._id), r]));
  await Item.bulkWrite(
    ids.map((id) => {
      const r = byId.get(String(id)) || { n: 0, sum: 0, sumSq: 0 };
      return { updateOne: { filter: { _id: id }, update: { $set: { 'stats.n': r.n, 'stats.sumScore': r.sum, 'stats.sumSqScore': r.sumSq } } } };
    }),
    { throwOnValidationError: true }
  );
  return ids.length;
}

/**
 * Delete everything stored for this user.
 * @param deleteAccount also remove the user document
 * @returns counts per collection
 */
export async function deleteUserData(userId, { deleteAccount = false } = {}) {
  const user = new mongoose.Types.ObjectId(String(userId));
  const answers = await Answer.find({ user }).select('itemId evaluation').lean();
  const itemIds = answers.map((a) => a.itemId).filter(Boolean);
  const sessions = await InterviewSession.find({ user }).select('_id').lean();

  const counts = {
    evaluations: (await AnswerEvaluation.deleteMany({ $or: [{ _id: { $in: answers.map((a) => a.evaluation).filter(Boolean) } }, { session: { $in: sessions.map((s) => s._id) } }] })).deletedCount,
    answers: (await Answer.deleteMany({ user })).deletedCount,
    interviews: (await InterviewSession.deleteMany({ user })).deletedCount,
    analyses: (await Analysis.deleteMany({ user })).deletedCount,
    aptitudeSessions: (await AptitudeSession.deleteMany({ user })).deletedCount,
    mastery: (await SkillMastery.deleteMany({ user })).deletedCount,
    jobs: (await Job.deleteMany({ user })).deletedCount,
    lessonViews: (await LessonView.deleteMany({ user })).deletedCount,
    studyAssignments: (await StudyAssignment.deleteMany({ user })).deletedCount,
  };
  counts.itemsRecomputed = await recomputeItemStats(itemIds);
  if (deleteAccount) counts.account = (await User.deleteOne({ _id: user })).deletedCount;
  return counts;
}
