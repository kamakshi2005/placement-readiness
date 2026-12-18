import mongoose from 'mongoose';

// One answer = one row of the evaluation data set. It copies the question's metadata
// (skills, difficulty, phase, attempt) so per-skill analysis and CSV export need no joins.
// Module 4 will add the rubric scores to this same document.
const answerSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    session: { type: mongoose.Schema.Types.ObjectId, ref: 'InterviewSession', required: true },
    // Phase 9: HR practice answers may have no analysis
    analysis: { type: mongoose.Schema.Types.ObjectId, ref: 'Analysis', required: function () { return !this.hrSkill; } },
    hrSkill: String, // Phase 9: HR practice answers (copied from the question)
    hrQuestionId: String,
    questionIndex: { type: Number, required: true },

    category: { type: String, enum: ['technical', 'project', 'hr'], required: true },
    skills: [String],
    canonicalSkills: { type: [String], index: true },
    skillSource: String,
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'] },
    phase: { type: String, enum: ['baseline', 'practice', 'posttest'], required: true },
    mode: String,
    studyGroup: { type: String, enum: ['A', 'B', null], default: null },
    attemptNumber: { type: Number, required: true },

    text: { type: String, default: '' },
    // answered  = submitted in time
    // skipped   = student pressed Skip, or submitted an empty answer
    // timed_out = timer ran out (any text typed so far is kept)
    // not_reached = interview abandoned before this question
    // Module 4 scores everything except "answered" as 0.
    status: { type: String, enum: ['answered', 'skipped', 'timed_out', 'not_reached'], required: true },

    shownAt: Date,
    submittedAt: Date,
    timeTakenSec: Number,
    timeLimitSec: Number,

    // ---- Phase 1 scoring (copied from the latest AnswerEvaluation, for quick queries) ----
    evaluation: { type: mongoose.Schema.Types.ObjectId, ref: 'AnswerEvaluation' },
    score: Number, // 0–100
    scoreMin: Number, // lowest / highest overall score across the scoring runs
    scoreMax: Number,
    uncertain: Boolean,
    scoreConfidence: Number, // 0–1, from the evaluation (Phase 2 uses it as evidence weight)

    // Phase 3 (adaptive sessions)
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', index: true },
    feedbackShownAt: Date, // practice: score + key points shown right after answering

    // Phase 4: main = a planned / selected question; followup = a probing follow-up on the main answer
    // at parentIndex; retry = a hinted second attempt at the main question at parentIndex (practice)
    kind: { type: String, enum: ['main', 'followup', 'retry'], default: 'main' },
    parentIndex: Number,
    // Phase 8: why the question was asked (quick_check = the skip-the-lesson check; outcome = Phase 10 outcome
    // question). notLearned = the student pressed "I haven't learned this yet" (stored as not_reached: no evidence)
    purpose: { type: String, enum: ['practice', 'quick_check', 'outcome'], default: undefined },
    notLearned: Boolean,
    hinted: Boolean, // the student saw a hint before answering (retry)

    // The student has seen the model answer for this question. Later phases discount repeat
    // questions whose answer the student already saw.
    referenceShown: { type: Boolean, default: false },
    referenceShownAt: Date,
  },
  { timestamps: true }
);

// One answer per question — a double submit fails instead of creating a duplicate
answerSchema.index({ session: 1, questionIndex: 1 }, { unique: true });

export default mongoose.model('Answer', answerSchema);
