// Phase 3 — adaptive engine settings. Provisional values (see the Decision log in CLAUDE.md).

// Difficulty-aware BKT (KT-IDEM style): each difficulty level reads a score with its own
// guess = P(score ≥ 60 | not mastered) and slip = P(score < 60 | mastered).
// The 15 % uniform part of the score curves sets floors: slip ≥ 0.09, guess ≥ 0.06.
export const LEVEL_PARAMS = {
  easy: { guess: 0.35, slip: 0.1 }, // a good score proves little; a bad one is telling
  medium: { guess: 0.2, slip: 0.1 }, // = Phase 2 defaults
  hard: { guess: 0.08, slip: 0.25 }, // a good score is strong proof; a bad one is forgivable
};
export const LEVELS = ['easy', 'medium', 'hard'];

export const ADAPTIVE = {
  maxQuestions: 10, // per session
  maxPerSkill: 4, // per skill per session (the independence assumption weakens beyond this)
  studyNudge: { afterAnswers: 3, below: 0.4 }, // stop a skill: ≥ 3 answers this session and P < 40 %
  practiceTargetSuccess: 0.7, // practice picks the level whose predicted P(score ≥ 60) is closest
  learnPerQuestion: 0.05, // practice: learning between questions once feedback was shown
  expectedConfidence: 0.95, // evidence weight assumed when computing expected information gain
  importance: { required: 2, nice_to_have: 1 },
  timeLimitSec: 180,
};

// Item bank
export const BANK = {
  promptVersion: 'b4', // item-writing prompt (b2: + one hint per key point; b3: hints name a concept/step, no metaphors; b4: ≥ 4 key points for medium/hard)
  rubricVersion: 'd1', // difficulty rubric below
  checkPromptVersion: 'c3', // quality check (c2: + hint-leak check; c3: key-point minimum per level, MIN_KEY_POINTS)
  skillsPerBatch: 3, // one flash call writes up to 3 skills × 3 levels = 9 items
};

// Phase 7 (B2): fewest key points an item may have, per level. With 3 key points one sentence per point gave
// full coverage (live: 98/100 for 4 sentences); harder questions must test more than naming three facts.
export const MIN_KEY_POINTS = { easy: 3, medium: 4, hard: 4 };

// Difficulty rubric given to the item writer AND the quality checker (version BANK.rubricVersion)
export const DIFFICULTY_RUBRIC = {
  easy: 'define or recall: what something is or does, a basic fact a fresher should know',
  medium: 'explain how or apply: how it works, why it is used, or how to use it in a given situation',
  hard: 'trade-offs, design or debugging: compare options, design a solution, or diagnose a problem',
};
