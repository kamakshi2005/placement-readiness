// Phase 8: one short lesson card per canonical technical skill, shared by all students. Written by AI once,
// checked by a second (lite) model, and shown only if the check passed and it is not flagged. Kamakshi approves
// the lessons used in the Phase 10 study (status 'approved'). Links are shown only if the code check passed.
import mongoose from 'mongoose';

const linkSchema = new mongoose.Schema(
  {
    url: String, // as proposed
    finalUrl: String, // after redirects
    host: String,
    title: String, // page <title> (or first <h1>) found by the check
    ok: Boolean, // passed every rule at checkedAt
    reason: String, // why not (off-allowlist, status 404, title does not name the skill, …)
    httpStatus: Number,
    source: String, // 'writer' (proposed by the lesson writer) | 'common' (hand-checked map)
    checkedAt: Date,
  },
  { _id: false }
);

const lessonSchema = new mongoose.Schema(
  {
    skill: { type: String, required: true }, // canonical
    name: String, // display name
    version: { type: Number, default: 1 }, // +1 on every rewrite (item coverage is judged per version)
    // edited = a person changed the text after the AI check (shown; not yet approved)
    status: { type: String, enum: ['ai_checked', 'edited', 'approved', 'flagged', 'failed'], required: true },
    content: {
      what: String,
      why: String,
      how: [String],
      example: { kind: { type: String, enum: ['code', 'scenario'] }, language: String, text: String },
      mistakes: [String],
      simpler: { text: String, example: String }, // the simpler re-teach ("explained another way")
    },
    links: [linkSchema], // checked links (ok or not); only ok ones are ever sent to students
    writer: { model: String, modelVersion: String, promptVersion: String, lastResort: Boolean, task: String },
    check: { passed: Boolean, notes: String, attempts: Number, model: String, modelVersion: String, promptVersion: String, recheckOf: String },
    approvedAt: Date,
    review: { note: String }, // how the approved version was reviewed (stored with the approval)
    flaggedReason: String,
    writtenAt: Date, // when the AI last WROTE the text (the flash cap counts these; edits do not)
    edited: { at: Date, note: String, fromVersion: Number }, // last human edit
    // earlier versions, kept on every edit or rewrite (newest last)
    history: [
      {
        _id: false,
        version: Number,
        status: String,
        content: mongoose.Schema.Types.Mixed,
        links: mongoose.Schema.Types.Mixed,
        writer: mongoose.Schema.Types.Mixed,
        check: mongoose.Schema.Types.Mixed,
        edited: mongoose.Schema.Types.Mixed,
        approvedAt: Date,
        review: mongoose.Schema.Types.Mixed,
        replacedAt: Date,
        replacedBy: String, // 'edit' | 'rewrite' | 'demo-file'
      },
    ],
  },
  { timestamps: true }
);
lessonSchema.index({ skill: 1 }, { unique: true });

/** Lessons that may be shown to students */
export const USABLE_STATUSES = ['ai_checked', 'edited', 'approved'];

export default mongoose.model('Lesson', lessonSchema);
