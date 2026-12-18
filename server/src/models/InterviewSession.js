import mongoose from 'mongoose';

// One question inside a session. The plan part (category, skills, source, difficulty) is
// decided in code; the text and reference answer come from the LLM.
const questionSchema = new mongoose.Schema(
  {
    index: { type: Number, required: true },
    category: { type: String, enum: ['technical', 'project', 'hr'], required: true },
    // Phase 9 (HR practice sessions): the HR skill id ('self-intro', …; canonical key hr:<id>), the question-set id
    // or template id + what filled it. Fixed-interview HR questions have none and stay out of HR mastery (D8).
    hrSkill: String,
    hrQuestionId: String,
    template: { type: { id: String, filledFrom: String, value: String }, default: undefined },
    untimed: Boolean, // Phase 9: no visible clock (the server still has a 20-minute safety limit)
    skills: [String], // JD skill names this question tests (display form)
    canonicalSkills: [String], // normalized names, used to group scores per skill
    // why these skills were chosen: a gap (missing/partial), a resume claim (matched),
    // general mode, the student's projects, or HR
    skillSource: { type: String, enum: ['missing', 'partial', 'matched', 'general', 'resume', 'hr', 'adaptive'], required: true },
    difficulty: { type: String, enum: ['easy', 'medium', 'hard'], required: true },
    timeLimitSec: { type: Number, required: true },
    text: { type: String, required: true },
    // Reference answer + key points for scoring. NEVER sent during the interview:
    // select:false hides it from queries, and the controller also strips it.
    // Key points have stable ids (k1, k2, …) so every scoring run, evaluation and
    // hand-label refers to the same point even when the order is shuffled.
    // (Sessions created before Phase 1 stored keyPoints as plain strings — see normalizeKeyPoints.)
    reference: {
      type: {
        answer: String,
        keyPoints: [mongoose.Schema.Types.Mixed], // [{ id: 'k1', text: '…' }]
      },
      select: false,
    },
    shownAt: Date, // set the first time the server sends this question (timer start)
    // Phase 3 (adaptive sessions): the bank item and WHY it was chosen
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item' },
    selection: {
      type: { goal: String, reason: String, details: String, infoGain: Number, predictedSuccess: Number, pBefore: Number },
      default: undefined,
    },
    // Phase 4: follow-ups and retries are questions of their own, inserted right after their main
    // question (parentIndex), so the timer / refresh / scoring logic works for them unchanged
    kind: { type: String, enum: ['main', 'followup', 'retry'], default: 'main' },
    // Phase 8: quick_check = the check that decides whether a lesson is needed (practice | quick_check | outcome)
    purpose: { type: String, enum: ['practice', 'quick_check', 'outcome'], default: undefined },
    parentIndex: Number,
    // probing follow-up: why it was asked and which words of the student's answer it refers to
    followUp: {
      type: {
        purpose: String, // clarify | deepen | challenge | missing
        quote: { start: Number, end: Number, text: String, matchType: String },
        model: String,
        modelVersion: String,
        promptVersion: String,
        ms: Number, // how long writing it took
      },
      default: undefined,
    },
    // retry: the hint shown (points to a key point the first attempt missed, without stating it)
    hint: { type: { keyPointId: String, text: String, source: String }, default: undefined },
  },
  { _id: false }
);

const interviewSessionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    // Phase 9: HR practice works without an analysis (templates just aren't personalised then)
    analysis: { type: mongoose.Schema.Types.ObjectId, ref: 'Analysis', required: function () { return this.adaptive?.domain !== 'hr'; } },

    // Study design: everyone does the same baseline (gap) and post-test; only practice differs.
    phase: { type: String, enum: ['baseline', 'practice', 'posttest'], required: true },
    // gap = weighted towards JD gaps, general = JD skills picked evenly,
    // targeted / retest = Module 5
    mode: { type: String, enum: ['gap', 'general', 'targeted', 'retest', 'adaptive'], required: true },
    studyGroup: { type: String, enum: ['A', 'B', null], default: null }, // snapshot at start
    preset: { type: String, required: true },
    counts: { technical: Number, project: Number, hr: Number },
    attemptNumber: { type: Number, required: true }, // 1 = this student's first interview

    status: { type: String, enum: ['in_progress', 'completed', 'abandoned'], default: 'in_progress' },
    currentIndex: { type: Number, default: 0 },
    questions: [questionSchema],
    completedAt: Date,

    // Phase 3: adaptive sessions (questions are appended one at a time)
    adaptive: {
      type: {
        goal: { type: String, enum: ['practice', 'assess'] },
        domain: { type: String, enum: ['technical', 'hr'], default: undefined }, // Phase 9: missing = technical
        company: String, // Phase 9 (HR): optional company name typed at the start (this session only)
        timed: Boolean, // Phase 9 (HR): 3-minute clock per answer (off by default)
        hrForced: String, // Phase 9 (HR): the skill whose guide card was just shown: its question comes next
        maxQuestions: Number,
        targets: [{ _id: false, skill: String, name: String, importance: String, pStart: Number }],
        stopped: [{ _id: false, skill: String, name: String, reason: String }], // "study first" etc.
        endReason: String,
        // Phase 4 (practice): a hint + second attempt is on offer for the answer at parentIndex
        // Phase 9 (HR): feedbackFirst = the feedback is already shown; the offer is "Try again using the feedback"
        pendingRetry: { type: { parentIndex: Number, keyPointId: String, hint: String, hintSource: String, feedbackFirst: Boolean, offeredAt: Date, declinedAt: Date }, default: undefined },
        // Phase 6: the result of the last adaptive step (written by the adaptive_step job, read by /current):
        // { at, retryOffered, ended, masteryChange: [...], cards: [{ questionIndex }] }
        lastResult: { type: mongoose.Schema.Types.Mixed, default: undefined },
        // Phase 6 demo: never write new bank items (flash) in this session; use the existing bank only
        noWrite: { type: Boolean, default: undefined },
        // Phase 8 (practice, teach-first): per-skill teaching state in this session, and a lesson waiting to be
        // read before the next question. teach: [{ skill, arm, stage, offerCheck, checkIndex, lessonShown,
        // simplerShown, dropLevel, outcome, pStart (P at the first encounter), dropLesson }] (stage: quick_check | check_requested | needs_lesson | needs_simpler |
        // lesson_pending | practice)
        teach: { type: [mongoose.Schema.Types.Mixed], default: undefined },
        pendingLesson: {
          // refresher: the student saw this lesson before -> offered, not forced; reason 'drop' = P fell below 40 % mid-session
          // Phase 9 (HR): kind 'hr_card' + cardId (no Lesson document)
          type: { skill: String, name: String, kind: String, offerCheck: Boolean, refresher: Boolean, reason: String, lesson: mongoose.Schema.Types.ObjectId, cardId: String, offeredAt: Date },
          default: undefined,
        },
      },
      default: undefined,
    },

    // Background scoring progress (Phase 1). none -> pending -> running -> done | failed,
    // or waiting_quota (not enough daily AI quota; retried every 15 min / after the reset)
    scoring: {
      status: { type: String, enum: ['none', 'pending', 'running', 'waiting_quota', 'done', 'failed'], default: 'none' },
      total: Number, // answers to score
      done: { type: Number, default: 0 },
      startedAt: Date,
      finishedAt: Date,
      error: String, // failure details, or the waiting-for-quota message
    },
    // First time the student viewed the scored results. The results list the key points
    // (incl. missing ones), which already reveals the gist of the model answers — later
    // phases should treat repeat questions after this date as "seen", like referenceShown.
    resultsViewedAt: Date,

    // Phase 4: every follow-up attempt (asked, or why not, and how long writing it took)
    // (rejected = a follow-up the code checks refused, kept for review; never shown to the student)
    followUpLog: [{ _id: false, parentIndex: Number, asked: Boolean, reason: String, rejected: { purpose: String, text: String }, ms: Number, at: Date }],

    config: {
      genModel: String, // requested model for question writing
      questionModelVersion: String, // model version that actually answered
      questionsLastResort: Boolean, // written by the lite last-resort model during a flash outage (2026-12-04)
      repair: mongoose.Schema.Types.Mixed, // multi-part repair call: model, flagged, rewritten
      promptVersion: String,
      temperature: Number,
      gapShare: Number,
      timeLimits: { technical: Number, project: Number, hr: Number },
      graceSec: Number,
    },
  },
  { timestamps: true }
);

interviewSessionSchema.index({ user: 1, createdAt: -1 });
// At most ONE in-progress interview per student (also protects against double-clicks)
interviewSessionSchema.index(
  { user: 1 },
  { unique: true, partialFilterExpression: { status: 'in_progress' }, name: 'one_in_progress_per_user' }
);

export default mongoose.model('InterviewSession', interviewSessionSchema);
