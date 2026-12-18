// The Express app (Phase 6: separate from index.js, so the API tests can use it without listening on a port).
import lessonRoutes from './routes/lessonRoutes.js';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import mongoose from 'mongoose';
import authRoutes from './routes/authRoutes.js';
import analysisRoutes from './routes/analysisRoutes.js';
import interviewRoutes from './routes/interviewRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import masteryRoutes from './routes/masteryRoutes.js';
import journeyRoutes from './routes/journeyRoutes.js';
import aptitudeRoutes from './routes/aptitudeRoutes.js';
import jobRoutes from './routes/jobRoutes.js';
import hrRoutes from './routes/hrRoutes.js';
import { rejectOperatorKeys, csrfGuard, apiLimiter } from './middleware/security.js';

export function createApp() {
  const app = express();
  // Behind Vercel's rewrite + Render's proxy the client IP is a few hops back (needed for per-IP limits)
  app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS ?? 0));
  app.disable('x-powered-by');

  // Security headers. The API only returns JSON, so the strictest content policy fits.
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));
  // No CORS: the browser reaches the API on the client's own origin (Vite proxy locally, Vercel rewrite live).
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  // health check: no limits, no auth (Render's health check + the client's "waking up" screen)
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      database: mongoose.connection.readyState === 1 ? 'connected' : 'not connected',
      time: new Date().toISOString(),
    });
  });

  app.use('/api', apiLimiter, rejectOperatorKeys, csrfGuard);
  app.use('/api/auth', authRoutes);
  app.use('/api/analysis', analysisRoutes);
  app.use('/api/interviews', interviewRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/mastery', masteryRoutes);
  app.use('/api/journey', journeyRoutes);
  app.use('/api/aptitude', aptitudeRoutes);
  app.use('/api/jobs', jobRoutes);
  app.use('/api/lessons', lessonRoutes);
  app.use('/api/hr', hrRoutes); // Phase 9

  // 404 for unknown API routes
  app.use('/api', (req, res) => res.status(404).json({ message: 'Route not found' }));

  // central error handler
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ message: 'Request is too large' });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON' });
    const status = err.status || 500;
    if (status >= 500) console.error(err); // 4xx are expected user errors, not worth a stack trace
    res.status(status).json({
      message: status >= 500 && !err.status ? 'Server error' : err.message,
      ...(err.sessionId && { sessionId: err.sessionId }), // e.g. "interview already in progress"
    });
  });
  return app;
}
