import mongoose from 'mongoose';

// Phase 3 — a reusable, generic technical question in the shared item bank.
// No resume context, so the same item can be asked to any student and gather answer statistics
// (later used to estimate item-specific difficulty; Phase 5 simulation only for now).
const itemSchema = new mongoose.Schema(
  {
    skill: { type: String, required: true }, // canonical, e.g. "node.js"
    name: String, // display name, e.g. "Node.js"
    level: { type: String, enum: ['easy', 'medium', 'hard'], required: true },
    text: { type: String, required: true },
    // reference answer + key points: never sent to students before they answer
    reference: {
      type: { answer: String, keyPoints: [mongoose.Schema.Types.Mixed] }, // keyPoints: [{ id, text }]
      select: false,
    },

    // provenance
    promptVersion: String, // item-writing prompt (BANK.promptVersion)
    rubricVersion: String, // difficulty rubric (BANK.rubricVersion)
    model: String,
    modelVersion: String,

    // one-time quality check at creation (BANK.checkPromptVersion)
    quality: {
      passed: Boolean,
      singleQuestion: Boolean, // code check (isMultiPart) AND the checker agree
      levelMatches: Boolean, // the checker's level for the rubric = the intended level
      checkerLevel: String,
      referenceOk: Boolean, // the reference answer is correct and answers the question
      notes: String,
      model: String,
      modelVersion: String,
      promptVersion: String,
    },
    active: { type: Boolean, default: true }, // false = failed the check; never asked

    // Phase 4: one hint per key point (stored inside reference.keyPoints[i].hint, server-only) and how
    // the hints were checked for leaks (a hint must point towards the key point without stating it)
    hints: {
      type: {
        source: String, // 'writer' (written with the item, b2) | 'backfill' (added later, h1)
        promptVersion: String,
        model: String,
        modelVersion: String,
        check: { model: String, modelVersion: String, promptVersion: String, leaked: Number, rewritten: Number, dropped: Number, codeFlagged: Number },
        at: Date,
      },
      default: undefined,
    },

    // Phase 7 (B2): key points added to an older item below MIN_KEY_POINTS (npm run bank:keypoints)
    keyPointBackfill: {
      type: {
        promptVersion: String, // k1
        model: String,
        modelVersion: String,
        check: { model: String, modelVersion: String },
        before: [String], // the key point texts before the back-fill
        added: [String], // ids of the key points added
        rejected: [{ _id: false, text: String, why: String }],
        at: Date,
      },
      default: undefined,
    },
    // Phase 8: does the skill's lesson teach this item? (one lite judgement per lesson version, prompt lv1).
    // Phase 10 outcome questions exclude lesson-covered items, so a lesson cannot simply be recalled.
    lessonCoverage: {
      type: {
        lesson: mongoose.Schema.Types.ObjectId,
        lessonVersion: Number,
        covered: Boolean, // >= half of the key points taught, or the question is the lesson's example
        asExample: Boolean,
        taughtKeyPoints: [String], // key point ids the lesson teaches
        model: String,
        modelVersion: String,
        promptVersion: String,
        at: Date,
      },
      default: undefined,
    },

    // answer statistics (raw sums so they can be combined; difficulty estimation later)
    stats: {
      n: { type: Number, default: 0 },
      sumScore: { type: Number, default: 0 },
      sumSqScore: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);
itemSchema.index({ skill: 1, level: 1, active: 1 });

export default mongoose.model('Item', itemSchema);
