// Phase 6: what each background job type does. Registered once at start-up (index.js, tests).
import { registerHandler } from './queue.js';
import { runAnalysis } from '../analysisService.js';
import { createFixedSession } from '../fixedInterview.js';
import { scoreSession } from '../scoring/evaluateSession.js';
import { runAdaptiveStep } from '../adaptive/adaptiveSession.js';
import { cleanupDemoUsers } from '../demo.js';

export function registerJobHandlers() {
  // resume–JD analysis (30–100 s). The payload holds REDACTED resume text only; it is cleared when the job ends.
  registerHandler('analysis', async (p) => {
    const analysis = await runAnalysis(p);
    return { analysisId: String(analysis._id) };
  });
  // fixed interview: write all questions in one call (15–90 s), then create the session
  registerHandler('questions', (p) => createFixedSession(p));
  // score a finished fixed interview (or the answered part of an abandoned one); waits for quota if needed
  registerHandler('score_session', async (p) => {
    await scoreSession(p.sessionId);
    return { sessionId: p.sessionId };
  });
  // adaptive practice / assessment: score the answer, update mastery, choose (or write) the next question
  registerHandler('adaptive_step', (p) => runAdaptiveStep(p.sessionId));
  // delete demo visitors' temporary accounts after 24 h
  registerHandler('demo_cleanup', () => cleanupDemoUsers());
}
