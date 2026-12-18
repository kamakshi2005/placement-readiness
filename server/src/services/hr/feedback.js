// Phase 9: feedback for an HR answer, built in CODE from the aggregated checkpoint labels and dimensions (like the
// Phase 7 technical feedback): it cannot contradict the highlights, and it never writes a story for the student.
//   strengths    = checkpoints covered (+ one AI line that passes the filters)
//   improvements = checkpoints missed / partly made (+ one AI line that passes the filters)
//   nextStep     = ONE concrete next step, written as a prompt ("Add what you did …"), chosen from the weakest part
// Filters on AI lines: no salary figures (D9), no first-person sentences (an AI line must not put words in the
// student's mouth), at most 220 characters.
import { salaryFigures } from './content.js';

// next-step prompts per weakest dimension: instructions, never example content
const NEXT_STEP = {
  specificity: 'Add one real example: what you did, and what happened. Use a number if you have one (people, days, marks).',
  relevance: 'Answer the exact question first, in your first sentence; then give your example.',
  structure: 'Give it a clear order: the situation in one line, what you did, and the result or what you learned.',
  authenticity: 'Replace the stock phrases with your own words and one detail only you would know.',
  length: { short: 'Say more: add your own part and the result, in two or three sentences.', long: 'Make it shorter: keep one example and the result, and cut the rest.' },
};

const firstPerson = /\b(I|I'm|I've|I'd|my|me|mine)\b/;
const cleanAi = (line) => {
  const t = String(line || '').trim();
  if (!t || t.length > 220 || salaryFigures(t).length || firstPerson.test(t)) return null;
  return t;
};

/** Sentences without salary figures (a model sometimes repeats the student's numbers) */
export function withoutFigures(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+/)
    .filter((s) => !salaryFigures(s).length)
    .join(' ')
    .trim();
}

/**
 * @param keyPoints   aggregated checkpoints [{ id, text, label }]
 * @param dimensions  { specificity, relevance, structure, authenticity: { value 0–4 }, length: { value 0–1, words, band } }
 * @param genericSpans majority-quoted generic phrases
 * @param ai          the representative run's own lines { strengths, improvements }
 */
export function hrFeedback({ keyPoints = [], dimensions = {}, genericSpans = [], ai = {} }) {
  const covered = keyPoints.filter((k) => k.label === 'covered');
  const partial = keyPoints.filter((k) => k.label === 'partial');
  const missing = keyPoints.filter((k) => k.label === 'missing');
  const strengths = covered.map((k) => `You did this: ${lower(k.text)}.`);
  const improvements = [...missing.map((k) => `Not in your answer yet: ${lower(k.text)}.`), ...partial.map((k) => `Only partly there: ${lower(k.text)}.`)];
  if (genericSpans.length) improvements.push(`Some phrases sound memorised (highlighted in amber): say the same thing with your own example.`);
  const aiS = (ai.strengths || []).map(cleanAi).find(Boolean);
  const aiI = (ai.improvements || []).map(cleanAi).find(Boolean);
  if (aiS) strengths.push(aiS);
  if (aiI) improvements.push(aiI);

  return { strengths, improvements, nextStep: nextStep(dimensions), ai: { strengths: ai.strengths || [], improvements: ai.improvements || [] } };
}

/** The one next step: length if clearly outside the band, else the lowest-rated AI dimension (ties: rubric order) */
export function nextStep(dimensions = {}) {
  const len = dimensions.length;
  if (len && len.value < 0.6 && len.words != null && len.band) return len.words < len.band[0] ? NEXT_STEP.length.short : NEXT_STEP.length.long;
  const order = ['specificity', 'relevance', 'structure', 'authenticity'];
  const scored = order.filter((d) => dimensions[d]?.value != null);
  if (!scored.length) return NEXT_STEP.specificity;
  const weakest = scored.reduce((w, d) => (dimensions[d].value < dimensions[w].value ? d : w), scored[0]);
  if (dimensions[weakest].value >= 4) return 'Strong answer. Practise saying it out loud in about the same length, without reading it.';
  return NEXT_STEP[weakest];
}

const lower = (t) => {
  const s = String(t || '').trim().replace(/\.$/, '');
  return s ? s[0].toLowerCase() + s.slice(1) : s;
};
