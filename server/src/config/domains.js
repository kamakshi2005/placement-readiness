// Phase 7 (C1/C2): the kinds of skill the engine tracks. Same BKT engine for all, parameters per domain.
//   technical — JD skills, AI-scored answers 0–100 (continuous curves, levels, hints, confirmation; Phases 2–4)
//   aptitude  — 8 quantitative topics, multiple choice checked in code (right/wrong = binary likelihood)
//   hr        — Phase 9 (not yet attempted by anyone; shown as "not yet")
// Skill keys of non-technical domains are namespaced ("aptitude:percentages") so they never clash with a
// technical skill of the same name.

export const DOMAINS = ['technical', 'aptitude', 'hr'];

/** The aptitude round is open (Part D, 2026-12-16) */
export const APTITUDE_ENABLED = true;

// The 8 aptitude topics in the RECOMMENDED order (basics first; untouched topics tie at the prior, so this order
// breaks the tie). Never forced: any topic can be practised at any time.
export const APTITUDE_TOPICS = [
  { id: 'percentages', name: 'Percentages' },
  { id: 'profit-loss', name: 'Profit & Loss' },
  { id: 'ratio-proportion', name: 'Ratio & Proportion' },
  { id: 'averages', name: 'Averages' },
  { id: 'number-system', name: 'Number System: HCF and LCM' },
  { id: 'simple-compound-interest', name: 'Simple & Compound Interest' },
  { id: 'time-work', name: 'Time & Work' },
  { id: 'time-speed-distance', name: 'Time, Speed & Distance' },
];
export const aptitudeKey = (topicId) => `aptitude:${topicId}`;
export const domainOfSkill = (skill) => (String(skill).startsWith('aptitude:') ? 'aptitude' : String(skill).startsWith('hr:') ? 'hr' : 'technical');

// Aptitude BKT (binary evidence). Guess 0.25: 4 options, a non-master still gets ~1 in 4 right; slip = careless
// arithmetic mistakes, more likely in longer calculations. One correct medium answer multiplies the odds by
// (1 − 0.10)/0.25 = 3.6, one wrong answer divides them by 0.75/0.10 = 7.5: 20 % -> 47 -> 76 -> 92 -> 98 % after 4 right.
export const APTITUDE = {
  prior: 0.2, // the resume says nothing about aptitude
  guess: 0.25,
  slip: { easy: 0.08, medium: 0.1, hard: 0.15 }, // easy 0.05 -> 0.08 (Kamakshi, 2026-12-16): a wrong easy answer divided the odds by 15
  learnPerQuestion: 0.05, // the worked solution after each answer is feedback (as in technical practice)
  range: { draws: 200, percentiles: [10, 90], priorFactor: [0.5, 2], learn: [0.02, 0.1], guess: [0.2, 0.35], slip: [0.03, 0.2] },
};

// ---------------- Phase 9: HR round ----------------
// The HR round opens only when all 8 guide cards and the question set are approved by Kamakshi
// (services/hr/content.js `hrContentApproved()`); this switch can keep it closed even then.
export const HR_ENABLED = true;

// The 8 HR skills (approved 2026-12-18, D1). `band` = the answer length (words) that gets full marks for length
// (scored in code; 0 at a quarter of the lower bound or 2.5 x the upper bound).
export const HR_SKILLS = [
  { id: 'self-intro', name: 'Introducing yourself', band: [120, 250] },
  { id: 'strengths-weaknesses', name: 'Strengths and weaknesses', band: [80, 220] },
  { id: 'motivation', name: 'Why this role and company', band: [80, 200] },
  { id: 'project-story', name: 'Talking about your project', band: [100, 250] },
  { id: 'teamwork-conflict', name: 'Teamwork and conflict', band: [100, 250] },
  { id: 'challenge-failure', name: 'Challenges and mistakes', band: [100, 250] },
  { id: 'career-goals', name: 'Goals and practical questions', band: [60, 200] },
  { id: 'salary', name: 'Salary expectations', band: [40, 120] },
];
export const hrKey = (id) => `hr:${id}`;
export const hrSkillOf = (key) => HR_SKILLS.find((s) => hrKey(s.id) === key || s.id === key) || null;

// HR BKT (provisional until the Phase 9 eval and sim:reliability -- --domain hr; see config/reliability.js).
// Continuous score evidence with the technical curves; one level (no easy/medium/hard).
export const HR = {
  prior: 0.3, // the resume says nothing about HR skills
  level: 'medium', // one level: guess 0.20, slip 0.10 (bkt.js levelParams)
  learnAfterFeedback: 0.05, // after each answer's feedback (as technical practice)
  learnAfterCard: 0.05, // after reading a guide card ("I've read it")
  maxPerSkill: 2, // questions per skill per session (retries not counted here; they count towards the session cap)
  sessionLengths: [5, 8],
  noRepeatDays: 30, // a question already answered is not asked again within 30 days while others remain
};
