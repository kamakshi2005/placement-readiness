import mongoose from 'mongoose';
import { DOMAINS } from '../config/domains.js';

// Latest mastery snapshot per student per skill (Phase 2). It is always RE-COMPUTED from the
// Answer records (services/mastery/masteryService.js), so changing a parameter and recomputing
// gives consistent values; this collection is a cache + the "why" log for the UI.
const skillMasterySchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    skill: { type: String, required: true }, // canonical name (Module 2 alias map), e.g. "node.js"
    name: String, // display name, e.g. "Node.js"
    // Phase 7: technical (JD skills) | aptitude ("aptitude:<topic>") | hr; older snapshots: migrate:phase7
    domain: { type: String, enum: DOMAINS, default: 'technical' },
    prior: Number,
    priorSource: String, // missing | partial | matched | unknown
    p: Number, // P(mastered), continuous evidence model
    range: { low: Number, high: Number }, // middle 80 % over plausible parameters
    pThreshold: Number, // baseline: same evidence, score ≥ 60 = correct
    status: { type: String, enum: ['not_yet', 'developing', 'confirming', 'mastered'] },
    confirmed: { type: Boolean, default: false }, // confirmation rule (decision.js)
    unaidedAnswers: Number,
    answers: Number, // evidence items
    uncertainAnswers: Number, // evidence items with scoring confidence < 0.9
    evidence: [
      {
        _id: false,
        answer: mongoose.Schema.Types.ObjectId,
        session: mongoose.Schema.Types.ObjectId,
        questionIndex: Number,
        question: String,
        status: String,
        score: Number,
        correct: Boolean, // Phase 7: aptitude answers (binary evidence)
        weight: Number,
        weightParts: { confidence: Number, share: Number, skipped: Number, repeat: Number, dependent: Number, reliability: Number },
        cap: Number, // Phase 7: max odds factor of this answer (config/reliability.js)
        // true = learning between interviews; a number = that learning rate (practice: per question)
        learnBefore: mongoose.Schema.Types.Mixed,
        level: String, // question difficulty (Phase 3)
        kind: String, // Phase 4: main | retry | followup
        hinted: Boolean, // Phase 4: read with the raised (hinted) guess
        pBefore: Number,
        pAfter: Number,
        at: Date,
      },
    ],
    // Phase 9 (HR): practice only (eval failed, D5) = P is not moved by answers; these numbers are shown instead
    practiceOnly: Boolean,
    practice: { answers: Number, mean: Number, last: Number, best: Number },
    params: mongoose.Schema.Types.Mixed, // the settings used (for reproducibility)
  },
  { timestamps: true }
);
skillMasterySchema.index({ user: 1, skill: 1 }, { unique: true });

export default mongoose.model('SkillMastery', skillMasterySchema);
