import mongoose from 'mongoose';

// Phase 7 (D3): one aptitude practice session (separate from InterviewSession, so an unfinished aptitude session
// never blocks a technical interview or the other way round). Questions come from code templates: each is stored
// as { templateId, templateVersion, seed } plus the rendered text, so it can be re-created exactly.
// The right option, the solution and the mistake reasons are stored here but are NEVER sent to the client before
// the question is answered (services/aptitude/session.js builds every response explicitly; tested).
const questionSchema = new mongoose.Schema(
  {
    index: Number,
    topic: String,
    level: { type: String, enum: ['easy', 'medium', 'hard'] },
    templateId: String,
    templateVersion: Number,
    seed: Number,
    stem: String,
    options: [String],
    unit: String,
    correctIndex: Number,
    solutionSteps: [String],
    distractorReasons: [String],
    card: { type: String, enum: ['card', 'simpler', null], default: null }, // shown before this question
    simplerShown: { type: Boolean, default: false }, // the student opened "Explain it another way"
    reason: String, // why this question (plain language)
    predictedSuccess: Number,
    shownAt: Date,
    timeLimitSec: Number, // only when the timer is on
    chosenIndex: Number,
    correct: Boolean,
    timedOut: { type: Boolean, default: false },
    ms: Number,
    answeredAt: Date,
    pBefore: Number, // topic mastery before / after this answer (for the feedback line)
    pAfter: Number,
    rangeAfter: { low: Number, high: Number },
  },
  { _id: false }
);

const aptitudeSessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ['in_progress', 'completed'], default: 'in_progress' },
    endedEarly: { type: Boolean, default: false },
    settings: {
      length: { type: Number, default: 15 },
      timer: { type: Boolean, default: false },
      focus: { type: String, default: null }, // topic id chosen by the student, or null (engine chooses)
    },
    questions: [questionSchema],
    // aptitude round (8 topics) before / after this session, for the results page
    readinessBefore: { value: Number, low: Number, high: Number },
    readinessAfter: { value: Number, low: Number, high: Number },
    completedAt: Date,
  },
  { timestamps: true }
);
// one aptitude session in progress per student
aptitudeSessionSchema.index({ user: 1 }, { unique: true, partialFilterExpression: { status: 'in_progress' }, name: 'one_in_progress' });

export default mongoose.model('AptitudeSession', aptitudeSessionSchema);
