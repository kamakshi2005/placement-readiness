// Fixed interviews (Module 3): plan in code, texts from ONE LLM call. Phase 6: runs as a job (type
// "questions"), because writing the questions takes 15–90 s on the free tier.
import Analysis from '../models/Analysis.js';
import InterviewSession from '../models/InterviewSession.js';
import { TIME_LIMITS, GRACE_SEC, GAP_SHARE } from '../config/interview.js';
import { buildPlan } from './interviewPlanner.js';
import { generateQuestions, QUESTION_PROMPT_VERSION, QUESTION_TEMPERATURE } from './questionGenerator.js';
import { modelInfo } from './llm.js';

const httpError = (status, message) => Object.assign(new Error(message), { status });

/**
 * Write the questions and create the session.
 * @returns {{ sessionId }}
 */
export async function createFixedSession({ userId, analysisId, phase, mode, group = null, preset }) {
  const analysis = await Analysis.findOne({ _id: analysisId, user: userId });
  if (!analysis) throw httpError(404, 'Analysis not found');
  if (await InterviewSession.exists({ user: userId, status: 'in_progress' })) {
    throw httpError(409, 'You already have an interview in progress. Finish or abandon it first.');
  }

  const { plan, counts } = buildPlan({ analysis, mode, preset });
  const earlier = await InterviewSession.find({ user: userId, analysis: analysis._id }).select('questions.text').lean();
  const previousQuestions = earlier.flatMap((s) => s.questions.map((q) => q.text)).slice(-30);

  const { questions: written, meta: qMeta } = await generateQuestions({ plan, analysis, previousQuestions });

  try {
    const session = await InterviewSession.create({
      user: userId,
      analysis: analysis._id,
      phase,
      mode,
      studyGroup: group,
      preset,
      counts,
      attemptNumber: (await InterviewSession.countDocuments({ user: userId })) + 1,
      questions: plan.map((p, i) => ({ ...p, text: written[i].text, reference: written[i].reference })),
      config: {
        genModel: modelInfo('questions').genModel,
        questionModelVersion: qMeta.modelVersion, // the model that actually wrote them
        ...(qMeta.lastResort && { questionsLastResort: true }),
        ...(qMeta.repair && { repair: qMeta.repair }),
        promptVersion: QUESTION_PROMPT_VERSION,
        temperature: QUESTION_TEMPERATURE,
        gapShare: GAP_SHARE,
        timeLimits: TIME_LIMITS,
        graceSec: GRACE_SEC,
      },
    });
    return { sessionId: String(session._id) };
  } catch (e) {
    // unique "one in-progress interview" index: another interview started meanwhile
    if (e.code === 11000) throw httpError(409, 'You already have an interview in progress.');
    throw e;
  }
}
