import mongoose from 'mongoose';

// Phase 6: durable background job (AI work that must not hold an HTTP request).
// queued -> running -> done | failed, or waiting_quota (retried after the daily AI quota resets).
// Jobs live in MongoDB, so they survive restarts and the free host's sleep: the worker picks them up again
// when the server wakes. A running job holds a lease (lockedUntil); if the process dies, the lease expires
// and the job is claimed again.
const jobSchema = new mongoose.Schema(
  {
    type: { type: String, required: true }, // handler name (services/jobs/handlers.js)
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    // Dedupe key: at most ONE active (queued / running / waiting_quota) job per key, e.g. "step:<sessionId>"
    key: String,
    // Handler input. Cleared when the job is done (an analysis job carries redacted resume text); a failed job
    // keeps it for "try again" until the 7-day TTL removes the job.
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: { type: String, enum: ['queued', 'running', 'done', 'failed', 'waiting_quota'], default: 'queued' },
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 3 },
    runAt: { type: Date, default: Date.now }, // not before (backoff, quota reset)
    lockedUntil: Date, // lease of the worker running it
    startedAt: Date,
    finishedAt: Date,
    lastError: String, // shown to the user when failed / waiting_quota
    result: mongoose.Schema.Types.Mixed, // e.g. { analysisId } or { sessionId }
  },
  { timestamps: true }
);

jobSchema.index({ status: 1, runAt: 1 });
jobSchema.index({ key: 1 }, { unique: true, partialFilterExpression: { key: { $exists: true }, status: { $in: ['queued', 'running', 'waiting_quota'] } }, name: 'one_active_per_key' });
// finished jobs are only kept for a week (results and errors were already shown)
jobSchema.index({ finishedAt: 1 }, { expireAfterSeconds: 7 * 24 * 3600 });

export default mongoose.model('Job', jobSchema);
