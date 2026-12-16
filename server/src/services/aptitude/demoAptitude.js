// Phase 7 (addition B): sample aptitude progress for every new demo account — two finished sessions, one topic
// mastered (Percentages), one weak (Time & Work), others in between. Deterministic (fixed template seeds and a
// scripted right/wrong pattern), computed with the real templates and mastery code. No AI calls.
import AptitudeSession from '../../models/AptitudeSession.js';
import { templatesFor } from './templates/index.js';
import { buildAptitudeEvidence, traceTopic, aptitudeSnapshots } from './mastery.js';
import { aptitudeSkills, roundSummary } from '../journey.js';
import { APTITUDE } from '../../config/domains.js';

// [topic, level, right?, card shown before it]
const SCRIPT = [
  { daysAgo: 3, questions: [['percentages', 'easy', true, 'card'], ['percentages', 'medium', true], ['percentages', 'medium', true], ['profit-loss', 'easy', true, 'card'], ['profit-loss', 'medium', true], ['profit-loss', 'medium', false], ['time-work', 'easy', false, 'card'], ['time-work', 'easy', true]] },
  { daysAgo: 1, questions: [['percentages', 'hard', true, 'card'], ['percentages', 'hard', true], ['profit-loss', 'medium', true, 'card'], ['profit-loss', 'medium', true], ['averages', 'easy', true, 'card'], ['averages', 'medium', true], ['time-work', 'easy', false, 'card']] },
];

const round = (userId, sessions) => {
  const r = roundSummary(aptitudeSkills(aptitudeSnapshots(userId, sessions), APTITUDE.prior), { seed: `${userId}|round|aptitude`, domain: 'aptitude' });
  return { value: r.value, low: r.range.low, high: r.range.high };
};

export async function seedDemoAptitude(userId, now = new Date()) {
  const done = [];
  for (const [si, s] of SCRIPT.entries()) {
    const start = new Date(now.getTime() - s.daysAgo * 86400000);
    const session = {
      _id: new AptitudeSession()._id,
      user: userId,
      status: 'completed',
      settings: { length: s.questions.length, timer: false, focus: null },
      createdAt: start,
      updatedAt: start,
      completedAt: new Date(start.getTime() + s.questions.length * 90000),
      questions: s.questions.map(([topic, level, right, card], index) => {
        const t = templatesFor(topic, level)[0];
        const seed = 1000 * (si + 1) + index; // fixed: every demo account sees the same sample questions
        const q = t.generate(seed);
        const chosenIndex = right ? q.correctIndex : (q.correctIndex + 1) % 4;
        return {
          index, topic, level, templateId: t.id, templateVersion: t.version, seed,
          stem: q.stem, options: q.options, unit: q.unit, correctIndex: q.correctIndex, solutionSteps: q.solutionSteps,
          distractorReasons: q.distractorReasons.map((r) => r ?? ''), card: card || null, reason: 'Sample data.',
          shownAt: new Date(start.getTime() + index * 90000), answeredAt: new Date(start.getTime() + index * 90000 + 60000),
          chosenIndex, correct: right, ms: 60000,
        };
      }),
    };
    session.readinessBefore = round(String(userId), done);
    // mastery before / after each answer, from the same trace the app uses
    const evidence = buildAptitudeEvidence([...done, session]);
    for (const [topic, list] of evidence) {
      const { steps } = traceTopic(APTITUDE.prior, list);
      steps.forEach((st, i) => {
        if (String(st.session) !== String(session._id)) return;
        const q = session.questions[st.questionIndex];
        q.pBefore = i ? steps[i - 1].pAfter : APTITUDE.prior;
        q.pAfter = st.pAfter;
      });
      void topic;
    }
    done.push(session);
    session.readinessAfter = round(String(userId), done);
  }
  await AptitudeSession.collection.insertMany(done);
  return done.length;
}
