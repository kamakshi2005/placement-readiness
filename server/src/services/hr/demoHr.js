// Phase 9 (E): sample HR practice for every new demo account: one finished session two days ago with two fictional
// answers (a strong self-introduction and a generic "weakness" answer) and their stored evaluations, built once by
// `npm run demo:build-hr` from the replayed HR eval (demo/hr.json). Both guide cards count as seen, so the next HR
// session offers them as refreshers. Deterministic, no AI calls. Visible only once the HR round is open.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import InterviewSession from '../../models/InterviewSession.js';
import Answer from '../../models/Answer.js';
import AnswerEvaluation from '../../models/AnswerEvaluation.js';
import LessonView from '../../models/LessonView.js';
import { HR, HR_SKILLS, hrKey } from '../../config/domains.js';
import { HR_PROMPT_VERSION } from '../scoring/hrRubric.js';
import { HR_TIME } from './session.js';
import { loadHrContent, contentHash } from './content.js';
import { recomputeMastery } from '../mastery/masteryService.js';

const FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'demo', 'hr.json');
let cached;
function sample() {
  if (cached === undefined) cached = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
  return cached;
}

export async function seedDemoHr(userId, now = new Date()) {
  const data = sample();
  if (!data?.answers?.length) return null;
  const start = new Date(now.getTime() - 2 * 86400000);
  const at = (min) => new Date(start.getTime() + min * 60000);
  const attemptNumber = (await InterviewSession.countDocuments({ user: userId })) + 1;
  const content = loadHrContent();

  const questions = data.answers.map((a, index) => {
    const skill = HR_SKILLS.find((s) => s.id === a.skill);
    return {
      index,
      category: 'hr',
      skills: [skill.name],
      canonicalSkills: [hrKey(skill.id)],
      skillSource: 'hr',
      difficulty: HR.level,
      timeLimitSec: HR_TIME.untimedSec,
      untimed: true,
      text: a.questionText,
      reference: { answer: '', keyPoints: a.checkpoints },
      hrSkill: skill.id,
      hrQuestionId: a.questionId,
      shownAt: at(index * 6 + 2),
      selection: { goal: 'practice', reason: `${skill.name}: you haven't practised this yet.`, pBefore: HR.prior },
    };
  });
  const session = await InterviewSession.create({
    user: userId,
    phase: 'practice',
    mode: 'adaptive',
    preset: 'hr',
    attemptNumber,
    status: 'completed',
    currentIndex: questions.length,
    completedAt: at(questions.length * 6),
    resultsViewedAt: at(questions.length * 6),
    questions,
    adaptive: {
      domain: 'hr',
      goal: 'practice',
      maxQuestions: questions.length,
      targets: HR_SKILLS.map((s) => ({ skill: hrKey(s.id), name: s.name, importance: 'required', pStart: HR.prior })),
      stopped: [],
      timed: false,
    },
    scoring: { status: 'done', total: questions.length, done: questions.length, startedAt: at(1), finishedAt: at(questions.length * 6) },
    config: { promptVersion: HR_PROMPT_VERSION },
  });

  for (const [index, a] of data.answers.entries()) {
    const q = questions[index];
    const answer = await Answer.create({
      user: userId,
      session: session._id,
      questionIndex: index,
      category: 'hr',
      skills: q.skills,
      canonicalSkills: q.canonicalSkills,
      skillSource: 'hr',
      difficulty: q.difficulty,
      phase: 'practice',
      mode: 'adaptive',
      attemptNumber,
      text: a.text,
      status: 'answered',
      shownAt: q.shownAt,
      submittedAt: at(index * 6 + 5),
      timeTakenSec: 180,
      timeLimitSec: q.timeLimitSec,
      hrSkill: q.hrSkill,
      hrQuestionId: q.hrQuestionId,
      kind: 'main',
      feedbackShownAt: at(index * 6 + 6),
    });
    const { _id, answer: _a, session: _s, user: _u, ...ev } = a.evaluation; // ids come from this account
    const evaluation = await AnswerEvaluation.create({ ...ev, answer: answer._id, session: session._id, user: userId, questionIndex: index, version: 1 });
    await Answer.updateOne(
      { _id: answer._id },
      { $set: { evaluation: evaluation._id, score: evaluation.score, scoreMin: evaluation.scoreMin, scoreMax: evaluation.scoreMax, uncertain: evaluation.uncertain, scoreConfidence: evaluation.confidence?.value } }
    );
    const card = content.cards.get(q.hrSkill);
    await LessonView.create({
      user: userId,
      session: session._id,
      skill: hrKey(q.hrSkill),
      kind: 'hr_card',
      cardId: q.hrSkill,
      ...(card && { cardHash: contentHash(card) }),
      shownAt: at(index * 6),
      closedAt: at(index * 6 + 2),
      action: 'continue',
      learn: true,
    });
  }
  await recomputeMastery(userId, { domains: ['hr'] });
  return session;
}
