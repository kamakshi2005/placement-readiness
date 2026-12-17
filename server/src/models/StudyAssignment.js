// Phase 8 (for the Phase 10 study): which arm a student's skill GROUP is in. Assigned once, never changed.
// Only created when STUDY_ARMS=on; everyone else (and every demo account) is teach-first.
import mongoose from 'mongoose';

const studyAssignmentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    group: { type: String, required: true }, // category id, or "other:<skill>"
    category: String,
    arm: { type: String, enum: ['teach_first', 'practice_only'], required: true },
    seed: { type: String, required: true }, // the student's randomisation seed (same for all their groups)
    order: Number, // position in the seeded order (0 = first assigned)
    taxonomyVersion: String,
    skills: [String], // the canonical skills that brought this group in, with how each was categorised
    categorisedBy: [{ _id: false, skill: String, how: String }], // 'list' | 'ai' (lite, cached)
    assignedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);
studyAssignmentSchema.index({ user: 1, group: 1 }, { unique: true });

export default mongoose.model('StudyAssignment', studyAssignmentSchema);
