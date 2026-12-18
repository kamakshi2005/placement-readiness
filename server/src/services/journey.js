// Phase 7 (C4): the Placement Journey: rounds, overall readiness, "practise next", recent wins.
// Pure functions (the controller loads the data), unit-tested in test/journey.test.js.
//
// Honest numbers:
//   - A ROUND's value is the importance-weighted mean of P over ALL its skills; skills not practised yet count at
//     their starting estimate (so "5 of 8 practised" is shown next to it, and their uncertainty widens the range).
//   - A round's RANGE uses the SAME parameter draw for every skill of the round (if the scorer is lenient, it is
//     lenient everywhere): per draw the weighted mean is computed, and the range is the 10th–90th percentile of
//     those means. Averaging the skills' own ranges would be wrong (it ignores that the skills share the model).
//   - READINESS is the equal-weight mean of the rounds WITH DATA (Aptitude, Technical; HR from Phase 9), with its
//     range from the same per-draw values. The resume is not averaged in: it already sets Technical's starting
//     point, so counting the match score too would count it twice.
import { canonicalSkill } from './skillNames.js';
import { drawParamSets, traceWithDraw, percentile } from './mastery/bkt.js';
import { PRIORS, RANGE, MASTERED_AT } from '../config/mastery.js';
import { ADAPTIVE } from '../config/adaptive.js';
import { APTITUDE_TOPICS, APTITUDE_ENABLED, aptitudeKey, HR_SKILLS, HR, hrKey } from '../config/domains.js';
import { HR_PRACTICE_ONLY } from '../config/reliability.js';
import { drawAptitudeParams, traceWithAptDraw } from './aptitude/mastery.js';

export const WIN_DAYS = 14;
export const WIN_UP = 0.15;
export const CAPTION = "Based on Aptitude and Technical; your resume sets Technical's starting point.";

// How each domain re-traces a skill under one parameter draw (shared across the round's skills)
const MODELS = {
  technical: { draws: (seed) => drawParamSets(seed), trace: (prior, evidence, d) => traceWithDraw(prior, evidence, d) },
  aptitude: { draws: (seed) => drawAptitudeParams(seed), trace: (prior, evidence, d) => traceWithAptDraw(prior, evidence, d) },
  // Phase 9: HR uses the technical curves (one level) with its own reliability + cap carried by each evidence step
  hr: { draws: (seed) => drawParamSets(seed), trace: (prior, evidence, d) => traceWithDraw(prior, evidence, d) },
};
export function registerDomainModel(domain, model) {
  MODELS[domain] = model;
}

/**
 * @param skills [{ skill, name, weight, prior, p, evidence, status, answers }]
 * @returns { value, range: { low, high }, perDraw, practised, total, mastered }
 */
export function roundSummary(skills, { seed, domain = 'technical' }) {
  if (!skills.length) return { value: null, range: null, perDraw: null, practised: 0, total: 0, mastered: 0 };
  const W = skills.reduce((s, k) => s + k.weight, 0);
  const value = skills.reduce((s, k) => s + k.weight * k.p, 0) / W;
  const model = MODELS[domain];
  const perDraw = model.draws(seed).map((d) => skills.reduce((s, k) => s + k.weight * model.trace(k.prior, k.evidence || [], d), 0) / W);
  const sorted = [...perDraw].sort((a, b) => a - b);
  return {
    value,
    range: { low: percentile(sorted, RANGE.percentiles[0]), high: percentile(sorted, RANGE.percentiles[1]) },
    perDraw,
    practised: skills.filter((k) => k.answers > 0).length,
    total: skills.length,
    mastered: skills.filter((k) => k.status === 'mastered').length,
  };
}

/** Readiness: equal-weight mean of the rounds that have data (≥ 1 practised skill) */
export function readiness(rounds) {
  const counted = rounds.filter((r) => r.summary?.practised > 0);
  if (!counted.length) return { value: null, range: null, counted: [], notCounted: rounds.map((r) => r.id) };
  const value = counted.reduce((s, r) => s + r.summary.value, 0) / counted.length;
  const n = Math.min(...counted.map((r) => r.summary.perDraw.length));
  const perDraw = Array.from({ length: n }, (_, i) => counted.reduce((s, r) => s + r.summary.perDraw[i], 0) / counted.length).sort((a, b) => a - b);
  return {
    value,
    range: { low: percentile(perDraw, RANGE.percentiles[0]), high: percentile(perDraw, RANGE.percentiles[1]) },
    counted: counted.map((r) => r.id),
    notCounted: rounds.filter((r) => !counted.includes(r)).map((r) => r.id),
  };
}

/** "HR isn't attempted yet, so it isn't counted." for every round without data */
export function notCountedText(ids, names) {
  if (!ids.length) return '';
  const list = ids.map((id) => names[id]);
  const joined = list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
  return `${joined} ${list.length === 1 ? "isn't" : "aren't"} attempted yet, so ${list.length === 1 ? "it isn't" : "they aren't"} counted.`;
}

/**
 * Technical round skills: the JD skills of the LATEST analysis (required ×2, as in the match score), each with its
 * snapshot if practised, else its starting estimate from the analysis. Without an analysis: the practised skills.
 */
export function technicalSkills(analysis, snapshots) {
  const snap = new Map(snapshots.filter((s) => (s.domain || 'technical') === 'technical').map((s) => [s.skill, s]));
  const fromSnap = (s, extra = {}) => ({ skill: s.skill, name: s.name, prior: s.prior, p: s.p, range: s.range, evidence: s.evidence, status: s.status, answers: s.answers, ...extra });
  if (!analysis) return [...snap.values()].map((s) => fromSnap(s, { importance: 'required', weight: ADAPTIVE.importance.required }));
  const seen = new Set();
  const out = [];
  for (const r of analysis.results || []) {
    const skill = canonicalSkill(r.canonical || r.jdSkill);
    if (!skill || seen.has(skill)) continue;
    seen.add(skill);
    const weight = ADAPTIVE.importance[r.importance] ?? 1;
    const s = snap.get(skill);
    out.push(
      s
        ? fromSnap(s, { name: r.jdSkill || s.name, importance: r.importance, weight })
        : { skill, name: r.jdSkill, importance: r.importance, weight, prior: PRIORS[r.status] ?? PRIORS.unknown, p: PRIORS[r.status] ?? PRIORS.unknown, range: null, evidence: [], status: 'not_yet', answers: 0 }
    );
  }
  return out;
}

/** Aptitude round skills: the 8 topics, practised or at the starting estimate (Part D fills in the evidence) */
export function aptitudeSkills(snapshots, prior) {
  const snap = new Map(snapshots.filter((s) => s.domain === 'aptitude').map((s) => [s.skill, s]));
  return APTITUDE_TOPICS.map((t) => {
    const s = snap.get(aptitudeKey(t.id));
    return s
      ? { skill: s.skill, topic: t.id, name: t.name, weight: 1, prior: s.prior, p: s.p, range: s.range, evidence: s.evidence, status: s.status, answers: s.answers }
      : { skill: aptitudeKey(t.id), topic: t.id, name: t.name, weight: 1, prior, p: prior, range: null, evidence: [], status: 'not_yet', answers: 0 };
  });
}

/** Phase 9: HR round skills: the 8 HR skills, practised (with practice numbers) or at the starting estimate */
export function hrSkills(snapshots) {
  const snap = new Map(snapshots.filter((s) => s.domain === 'hr').map((s) => [s.skill, s]));
  return HR_SKILLS.map((h) => {
    const s = snap.get(hrKey(h.id));
    return s
      ? { skill: s.skill, hrSkill: h.id, name: h.name, weight: 1, prior: s.prior, p: s.p, range: s.range, evidence: s.evidence, status: s.status, answers: s.answers, practice: s.practice }
      : { skill: hrKey(h.id), hrSkill: h.id, name: h.name, weight: 1, prior: HR.prior, p: HR.prior, range: null, evidence: [], status: 'not_yet', answers: 0, practice: { answers: 0 } };
  });
}

/** Phase 9: practice-only HR round (D5): practised skills and the mean of their average scores, no P */
export function hrPracticeSummary(skills) {
  const done = skills.filter((k) => k.practice?.answers > 0);
  return {
    practiceOnly: true,
    practised: done.length,
    total: skills.length,
    answers: done.reduce((t, k) => t + k.practice.answers, 0),
    meanScore: done.length ? Math.round(done.reduce((t, k) => t + k.practice.mean, 0) / done.length) : null,
  };
}

/** The readiness caption; with HR counted (measured HR only) it names the equal weighting (D10) */
export const CAPTION_WITH_HR = "Based on Aptitude, Technical and HR, weighted equally; your resume sets Technical's starting point.";
export const captionFor = (counted) => (counted.includes('hr') ? CAPTION_WITH_HR : CAPTION);

/** The 3 weakest skills not yet mastered; ties: required technical first, then the recommended order */
export function practiseNext(skills, n = 3) {
  const rank = (k) => (k.domain === 'technical' && k.importance === 'required' ? 0 : 1);
  return skills
    .map((k, i) => ({ ...k, order: i }))
    .filter((k) => k.status !== 'mastered')
    .sort((a, b) => Math.round(a.p * 100) - Math.round(b.p * 100) || rank(a) - rank(b) || a.order - b.order)
    .slice(0, n);
}

/** Skills confirmed as mastered, or up ≥ 15 points, within the last 14 days */
export function recentWins(skills, now = new Date()) {
  const since = now.getTime() - WIN_DAYS * 86400000;
  const wins = [];
  for (const k of skills) {
    const steps = (k.evidence || []).filter((e) => e.at && new Date(e.at).getTime() >= since);
    if (!steps.length) continue;
    const from = steps[0].pBefore;
    if (k.status === 'mastered') wins.push({ skill: k.skill, name: k.name, domain: k.domain, kind: 'mastered', from, p: k.p, range: k.range });
    else if (k.p - from >= WIN_UP) wins.push({ skill: k.skill, name: k.name, domain: k.domain, kind: 'up', from, since: steps[0].at, p: k.p, range: k.range });
  }
  return wins.sort((a, b) => (a.kind === b.kind ? b.p - b.from - (a.p - a.from) : a.kind === 'mastered' ? -1 : 1)).slice(0, 4);
}

const pc = (p) => `${Math.round(p * 100)}%`;

/** One sentence: what to do next, built from the data */
export function nextStep({ analysis, technical, aptitude, aptitudeEnabled = APTITUDE_ENABLED, hr = [], hrEnabled = false }) {
  if (!analysis && !technical.length) return { text: 'Next up: analyse your resume against a job description to find your skill gaps.', round: 'resume' };
  const confirming = technical.find((k) => k.status === 'confirming');
  if (confirming) return { text: `Next up: one confirming question on ${confirming.name} in your next Technical practice.`, round: 'technical' };
  if (!technical.some((k) => k.answers > 0)) return { text: 'Next up: start Technical practice; your first answers replace the starting estimates.', round: 'technical' };
  if (aptitudeEnabled && !aptitude.some((k) => k.answers > 0)) return { text: 'Next up: try the Aptitude round; each topic starts with a short explanation.', round: 'aptitude' };
  if (hrEnabled && !hr.some((k) => k.answers > 0)) return { text: 'Next up: try HR practice; each skill starts with a short guide.', round: 'hr' };
  const close = aptitudeEnabled ? aptitude.filter((k) => k.status !== 'mastered' && k.p >= 0.7) : [];
  if (close.length >= 2) return { text: `Next up: finish Aptitude: you're close on ${close.length} topics.`, round: 'aptitude' };
  const [weak] = practiseNext([...technical.map((k) => ({ ...k, domain: 'technical' })), ...(aptitudeEnabled ? aptitude.map((k) => ({ ...k, domain: 'aptitude' })) : [])], 1);
  if (!weak) return { text: 'Everything you practised is mastered. Well done: keep it fresh with an assessment now and then.', round: 'technical' };
  return { text: `Next up: practise ${weak.name}; it's your lowest at ${pc(weak.p)}.`, round: weak.domain };
}

/** The whole Journey payload (pure). `snapshots` = this user's SkillMastery docs (with evidence). */
export function buildJourney({ userId, analysis, analysesCount = analysis ? 1 : 0, snapshots, now = new Date(), aptitudeEnabled = APTITUDE_ENABLED, aptitudePrior = 0.2, hrEnabled = false, hrPracticeOnly = HR_PRACTICE_ONLY }) {
  const technical = technicalSkills(analysis, snapshots);
  const aptitude = aptitudeSkills(snapshots, aptitudePrior);
  const techSummary = roundSummary(technical, { seed: `${userId}|round|technical`, domain: 'technical' });
  const aptSummary = aptitudeEnabled && MODELS.aptitude ? roundSummary(aptitude, { seed: `${userId}|round|aptitude`, domain: 'aptitude' }) : { ...roundSummary([], {}), total: aptitude.length };
  // Phase 9: HR. Practice only (D5): shown with practice numbers, NOT counted in readiness. Measured: counted
  // equally with the other rounds (D10, a design choice).
  const hr = hrSkills(snapshots);
  const hrMeasured = hrEnabled && !hrPracticeOnly;
  const hrSummary = !hrEnabled ? { ...roundSummary([], {}), total: hr.length } : hrPracticeOnly ? hrPracticeSummary(hr) : roundSummary(hr, { seed: `${userId}|round|hr`, domain: 'hr' });
  const hrStatus = !hrEnabled ? 'coming_soon' : !hrSummary.practised ? 'not_started' : hrPracticeOnly ? 'practice_only' : hrSummary.mastered === hrSummary.total ? 'mastered' : 'in_progress';
  const counts = analysis ? { skills: (analysis.results || []).length, gaps: (analysis.results || []).filter((r) => r.status !== 'matched').length } : null;
  const rounds = [
    { id: 'resume', name: 'Resume analysis', status: analysis ? 'done' : 'not_started', counts, analysisId: analysis?._id, analyses: analysesCount, matchScore: analysis?.matchScore },
    { id: 'aptitude', name: 'Aptitude', status: !aptitudeEnabled ? 'coming_soon' : aptSummary.practised ? (aptSummary.mastered === aptSummary.total ? 'mastered' : 'in_progress') : 'not_started', summary: aptSummary },
    { id: 'technical', name: 'Technical', status: techSummary.practised ? (techSummary.total && techSummary.mastered === techSummary.total ? 'mastered' : 'in_progress') : technical.length ? 'not_started' : 'locked', summary: techSummary },
    { id: 'hr', name: 'HR', status: hrStatus, summary: hrSummary, ...(hrEnabled && hrPracticeOnly && { note: 'Practice only, not counted in readiness.' }) },
  ];
  // a practice-only HR round is never counted (it has no P); a closed one has no data, so it reads "not attempted"
  const scored = rounds.filter((r) => r.id === 'aptitude' || r.id === 'technical' || (r.id === 'hr' && (hrMeasured || !hrEnabled)));
  const ready = readiness(scored);
  const names = { aptitude: 'Aptitude', technical: 'Technical', hr: 'HR' };
  const all = [
    ...technical.map((k) => ({ ...k, domain: 'technical' })),
    ...(aptitudeEnabled ? aptitude.map((k) => ({ ...k, domain: 'aptitude' })) : []),
    ...(hrMeasured ? hr.map((k) => ({ ...k, domain: 'hr' })) : []),
  ];
  const strip = ({ evidence, perDraw, ...rest }) => rest; // the payload never needs the raw logs
  return {
    nextStep: nextStep({ analysis, technical, aptitude, aptitudeEnabled, hr, hrEnabled }),
    readiness: {
      value: ready.value,
      range: ready.range,
      counted: ready.counted,
      caption: captionFor(ready.counted),
      // before Part D the aptitude round is not open yet: say so instead of "not attempted"
      notCounted: [
        notCountedText(ready.notCounted.filter((id) => aptitudeEnabled || id !== 'aptitude'), names),
        aptitudeEnabled ? '' : 'Aptitude opens in the next update.',
        hrEnabled && hrPracticeOnly ? 'HR is practice only for now, so it is not counted.' : '',
      ]
        .filter(Boolean)
        .join(' '),
    },
    rounds: rounds.map((r) => (r.summary ? { ...r, summary: strip(r.summary) } : r)),
    technical: technical.map(strip),
    aptitude: aptitude.map(strip),
    hr: hr.map(strip),
    hrRound: { open: hrEnabled, practiceOnly: hrPracticeOnly, sessionLengths: HR.sessionLengths },
    practiseNext: practiseNext(all).map(strip),
    recentWins: recentWins(all, now),
    masteredAt: MASTERED_AT,
  };
}
