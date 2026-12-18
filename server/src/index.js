import 'dotenv/config';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { registerJobHandlers } from './services/jobs/handlers.js';
import { startWorker, enqueue } from './services/jobs/queue.js';
import { ensureScoringJobs } from './services/scoring/evaluateSession.js';
import { loadDemoLessons } from './services/teach/demoLessons.js';

// Tokens can't be signed or checked without a secret, so refuse to start. In production it must be long.
const secret = process.env.JWT_SECRET || '';
if (!secret || (process.env.NODE_ENV === 'production' && secret.length < 32)) {
  console.error('❌ JWT_SECRET is missing (or shorter than 32 characters in production)');
  process.exit(1);
}

const PORT = process.env.PORT || 5000;
const app = createApp();

connectDB().then((connected) => {
  if (connected) {
    // Phase 6: the job worker. Jobs are stored in MongoDB, so anything queued before a restart or before the
    // free host went to sleep is picked up here, as soon as the server is up again.
    registerJobHandlers();
    startWorker();
    ensureScoringJobs().catch((e) => console.error('[scoring] start-up check failed', e.message));
    loadDemoLessons()
      .then((r) => (r.loaded || r.updated) && console.log(`[lesson] demo lessons: ${r.loaded} loaded, ${r.updated} updated to a newer version`))
      .catch((e) => console.error('[lesson] demo lessons not loaded', e.message));
    // demo clean-up: now and every hour while the server is awake (the job is deduplicated by its key)
    const cleanup = () => enqueue('demo_cleanup', {}, { key: 'demo_cleanup' }).catch((e) => console.error('[demo] cleanup', e.message));
    cleanup();
    setInterval(cleanup, 3600_000).unref();
  }
  app.listen(PORT, () => console.log(`🚀 Server running on http://localhost:${PORT}`));
});
