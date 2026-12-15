// Phase 7 (B1): feedback that can never contradict the key-point labels.
//
// Before: the key-point labels (green / rose / missing) were the MAJORITY of 2–3 scoring runs, but the
// strengths / "to improve" text was copied from ONE run. That run could think a point was missing when the
// majority marked it covered -> "To improve: mention memory savings" next to a green "memory savings".
// Now "to improve" is built in code from the aggregated labels; AI-written lines are only kept when they do
// not contradict them (same word-overlap test as the hint leak check, services/followups/hints.js).
import { contentWords } from '../followups/hints.js';

const MAX_CODE_ITEMS = 4;

// crude stem so "reuse / reusing / reuses" and "saves / savings" meet
const stem = (w) => (w.length > 4 ? w.replace(/(ings|ing|ed|es|e|s)$/, '') : w);
const stems = (text) => [...new Set(contentWords(text).map(stem))];

/**
 * Does the AI line talk about this key point? At least 2 shared word stems (all of a 1-word point) and at
 * least a third of the key point's stems. Deliberately generous: a false match only DROPS an AI line.
 */
export function mentions(line, keyPointText) {
  const kp = stems(keyPointText);
  if (!kp.length) return false;
  const l = new Set(stems(line));
  const shared = kp.filter((w) => l.has(w)).length;
  return shared >= Math.min(2, kp.length) && shared / kp.length >= 1 / 3;
}

/**
 * @param keyPoints  aggregated key points [{ text, label: covered | partial | missing }]
 * @param errors     accepted errors [{ text, explanation }]
 * @param ai         the representative run's { strengths, improvements }
 * @returns { strengths, improvements }  (improvements: missed points first, then partial, then errors, then ≤ 1 AI line)
 */
export function consistentFeedback({ keyPoints = [], errors = [], ai = {} }) {
  const covered = keyPoints.filter((k) => k.label === 'covered');
  const partial = keyPoints.filter((k) => k.label === 'partial');
  const missing = keyPoints.filter((k) => k.label === 'missing');

  const improvements = [
    ...missing.map((k) => `Add: ${k.text}`),
    ...partial.map((k) => `Explain more fully: ${k.text}`),
    ...errors.map((e) => `Check this: ${e.explanation || `"${e.text}" was judged incorrect`}`),
  ].slice(0, MAX_CODE_ITEMS);
  // one AI suggestion may follow, if it is not about a point already covered and not a repeat of the above
  const extra = (ai.improvements || []).find(
    (line) => !covered.some((k) => mentions(line, k.text)) && ![...missing, ...partial].some((k) => mentions(line, k.text))
  );
  if (extra && improvements.length < MAX_CODE_ITEMS + 1) improvements.push(extra);

  // strengths: AI lines that do not praise a point the majority says was missed or only partly made
  let strengths = (ai.strengths || []).filter((line) => ![...missing, ...partial].some((k) => mentions(line, k.text))).slice(0, 3);
  if (!strengths.length) strengths = covered.slice(0, 2).map((k) => `Covered: ${k.text}`);
  return { strengths, improvements };
}
