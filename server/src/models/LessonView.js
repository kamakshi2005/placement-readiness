// Phase 8: a lesson (or its simpler re-teach) shown to a student in a practice session, and what they did.
// learn = true when the student read it and continued to practice: the mastery model then applies the lesson's
// learning step before the next answer on the skill (TEACH.learn). "I already know this — check me" = learn false.
import mongoose from 'mongoose';

const lessonViewSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    session: { type: mongoose.Schema.Types.ObjectId, ref: 'InterviewSession' },
    skill: { type: String, required: true },
    lesson: { type: mongoose.Schema.Types.ObjectId, ref: 'Lesson' },
    lessonVersion: Number,
    kind: { type: String, enum: ['lesson', 'simpler', 'hr_card'], required: true },
    cardId: String, // Phase 9: HR guide card id + the hash of the card text shown
    cardHash: String,
    source: { type: String, enum: ['session', 'skill_row'], default: 'session' }, // opened mid-session or from the skills list
    shownAt: { type: Date, required: true },
    closedAt: Date,
    action: { type: String, enum: ['continue', 'check_me', 'closed', 'skip'] }, // skip = declined a refresher
    learn: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export default mongoose.model('LessonView', lessonViewSchema);
