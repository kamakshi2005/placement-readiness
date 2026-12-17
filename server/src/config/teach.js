// Phase 8: technical teach-first (plan docs/plans/phase-8.md, approved 2026-12-17 with changes).
// All numbers are provisional: the Phase 10 study is what can tell whether lessons help.

export const TEACH = {
  enabled: true, // practice sessions only; assessment and fixed interviews never teach
  // Quick check: one MEDIUM bank item. Skip the lesson only if BOTH hold (brief answers score ~89, so the score
  // alone is too lenient; Kamakshi 2026-12-17)
  quickCheck: { level: 'medium', skipScore: 75, skipP: 0.6 },
  // a skill with earlier unaided answers gets no check: lesson only if P < 40 % (the "study first" line)
  lessonBelowP: 0.4,
  // simpler re-teach after a lesson: the next answer < 40, or two answers in a row < 60; once per skill per session
  reteach: { below: 40, twoBelow: 60 },
  // learning steps (assumptions, tested by the Phase 10 study): lesson read = the between-interview rate,
  // simpler re-teach = the in-session rate
  learn: { lesson: 0.1, simpler: 0.05 },
  flashLessonsPerDay: 6, // past this (Pacific day) lite writes the lesson, flagged as backup model
  linkRecheckDays: 30,
  maxLinks: 3,
  link: { timeoutMs: 5000, maxBytes: 2 * 1024 * 1024, maxRedirects: 3 },
  prompts: { lesson: 'l1', check: 'lc2', coverage: 'lv1', category: 'sc1' },
};

// Phase 10 study switch: off by default. When on, every study student's skill GROUPS are split between the arms.
export const ARMS = ['teach_first', 'practice_only'];
export const studyArmsOn = () => process.env.STUDY_ARMS === 'on';
