import mongoose from 'mongoose';

// Phase 6: demo answers per visitor IP per (Pacific) day. Only a keyed hash of the IP is stored (in the key),
// and the document expires after 2 days.
const demoUsageSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true }, // "<day>|<hash of ip>"
    day: String,
    answers: { type: Number, default: 0 },
    aptitudeAnswers: { type: Number, default: 0 }, // Phase 7: aptitude answers need no AI, so a separate, generous limit
    createdAt: { type: Date, default: Date.now, expires: 2 * 24 * 3600 },
  },
  { versionKey: false }
);

export default mongoose.model('DemoUsage', demoUsageSchema);
