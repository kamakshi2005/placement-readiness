// Phase 9 (B): scores one HR answer. Same shape as scorer.js (technical): run A (3.5-flash-lite) + run B
// (3.1-flash-lite) with different wordings, run C only if they disagree, quotes verified, median per dimension,
// range = min–max of the runs, uncertain flag, continuous confidence. No database access (used by the app and by
// `npm run eval:hr`). Length is scored in code (hrLength.js).
import crypto from 'crypto';
import { generateJSON, embed, modelInfo } from '../llm.js';
import { modelsForTask } from '../../config/models.js';
import { findQuote, mergeSpans } from './evidence.js';
import { findExaminerDirectedText } from './manipulation.js';
import { aggregateKeyPoints, median, scoringConfidence } from './aggregate.js';
import { cosine } from '../matcher.js';
import { RUN_TEMPERATURE, THIRD_RUN_SCORE_GAP, UNCERTAIN_RANGE } from '../../config/scoring.js';
import { buildHrScoringPrompt, hrScoringSchema, HR_PROMPT_VERSION, HR_WEIGHTS, HR_DIMENSIONS } from './hrRubric.js';
import { lengthScore, wordCount } from './hrLength.js';
import { COMMON_SCRIPTS } from './hrScripts.js';

const TASK_FOR_VARIANT = { A: 'score_a', B: 'score_b', C: 'score_c' };
// provisional: the hint fires only for answers VERY close to a common script (embeddings rate merely related
// texts 0.8+); `npm run eval:hr` reports the similarity of every answer type so this can be checked
export const SCRIPT_HINT_AT = 0.92;

const clamp04 = (x) => Math.max(0, Math.min(4, Math.round(Number(x) || 0)));

function seededShuffle(arr, seedText) {
  let seed = parseInt(crypto.createHash('sha256').update(seedText).digest('hex').slice(0, 8), 16);
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Overall 0–100 from the four AI dimensions (0–4) and the code length score (0–1) */
export function hrOverall({ specificity, relevance, structure, authenticity, length }) {
  return Math.round(
    100 *
      (HR_WEIGHTS.specificity * (specificity / 4) +
        HR_WEIGHTS.relevance * (relevance / 4) +
        HR_WEIGHTS.structure * (structure / 4) +
        HR_WEIGHTS.authenticity * (authenticity / 4) +
        HR_WEIGHTS.length * length)
  );
}

let scriptVectors = null; // embedded once per process
/** Highest cosine similarity between the answer and a well-known memorised answer (null if embedding failed) */
export async function scriptSimilarity(answer) {
  try {
    if (!scriptVectors) scriptVectors = embed(COMMON_SCRIPTS);
    const [vectors, [a]] = await Promise.all([scriptVectors, embed([answer.slice(0, 4000)])]);
    return Number(Math.max(...vectors.map((v) => cosine(a, v))).toFixed(4));
  } catch (e) {
    scriptVectors = null;
    console.warn('[hr scoring] script similarity failed:', e.message);
    return null;
  }
}

async function hrRun({ variant, question, checkpoints, answer, seedKey, scriptHint, length }) {
  const ordered = variant === 'A' ? checkpoints : seededShuffle(checkpoints, `${seedKey}|${variant}`);
  const t = Date.now();
  const { data: raw, meta } = await generateJSON({
    task: TASK_FOR_VARIANT[variant],
    prompt: buildHrScoringPrompt(variant, { question, checkpoints: ordered, answer, scriptHint }),
    schema: hrScoringSchema(variant),
    temperature: RUN_TEMPERATURE,
  });
  const quotes = { returned: 0, verified: 0, fuzzy: 0, dropped: 0 };
  const verify = (q) => {
    quotes.returned++;
    const span = findQuote(answer, q);
    if (!span) {
      quotes.dropped++;
      return null;
    }
    quotes.verified++;
    if (span.matchType === 'fuzzy') quotes.fuzzy++;
    return span;
  };
  const byId = new Map((raw.checkpoints || []).map((k) => [k.id, k]));
  const keyPoints = checkpoints.map(({ id }) => {
    const k = byId.get(id);
    const label = ['covered', 'partial', 'missing'].includes(k?.label) ? k.label : 'missing';
    return { id, label, evidence: label === 'missing' ? [] : (k.evidence || []).map(verify).filter(Boolean) };
  });
  const generic = (raw.genericPhrases || []).slice(0, 3).map(verify).filter(Boolean);
  const concerns = (raw.concerns || [])
    .map((c) => {
      const span = verify(c.quote);
      return span ? { ...span, explanation: String(c.reason || '').trim() } : null;
    })
    .filter(Boolean);
  const dims = Object.fromEntries(HR_DIMENSIONS.map((d) => [d, clamp04(raw[d])]));
  return {
    variant,
    model: meta.model,
    modelVersion: meta.modelVersion,
    ...(meta.fallbackFrom && { fallbackFrom: meta.fallbackFrom }),
    kpOrder: ordered.map((k) => k.id),
    keyPoints,
    generic,
    concerns,
    ...dims,
    overall: hrOverall({ ...dims, length }),
    strengths: (raw.strengths || []).slice(0, 3),
    improvements: (raw.improvements || []).slice(0, 3),
    quotes,
    durationMs: Date.now() - t,
    raw,
  };
}

const needThird = ([a, b]) => Math.abs(a.overall - b.overall) > THIRD_RUN_SCORE_GAP || a.keyPoints.some((k, i) => b.keyPoints.find((x) => x.id === k.id)?.label !== k.label);

/**
 * Score an HR answer.
 * @param question { text, skillName }
 * @param checkpoints [{ id, text }]
 * @param band [lo, hi] words for full length marks
 * @param answer the (redacted) answer text
 */
export async function scoreHrAnswerText({ question, checkpoints, band, answer, seedKey }) {
  const words = wordCount(answer);
  const length = lengthScore(words, band);
  const similarity = await scriptSimilarity(answer);
  const scriptHint = similarity != null && similarity >= SCRIPT_HINT_AT;
  const args = { question, checkpoints, answer, seedKey, scriptHint, length };
  const runs = await Promise.all(['A', 'B'].map((variant) => hrRun({ ...args, variant })));
  if (needThird(runs)) {
    try {
      runs.push(await hrRun({ ...args, variant: 'C' }));
    } catch (e) {
      console.warn('[hr scoring] third run failed:', e.message);
    }
  }

  const kps = aggregateKeyPoints(runs, checkpoints, answer);
  const majority = Math.floor(runs.length / 2) + 1;
  const dim = (key) => {
    const v = runs.map((r) => r[key]);
    return { value: median(v), min: Math.min(...v), max: Math.max(...v) };
  };
  const dimensions = Object.fromEntries(HR_DIMENSIONS.map((d) => [d, dim(d)]));
  dimensions.length = { value: Math.round(length * 1000) / 1000, min: length, max: length, words, band };
  const score = hrOverall({ ...Object.fromEntries(HR_DIMENSIONS.map((d) => [d, dimensions[d].value])), length });
  const overalls = runs.map((r) => r.overall);
  const scoreMin = Math.min(score, ...overalls);
  const scoreMax = Math.max(score, ...overalls);

  // generic phrases / concerns: kept if a majority of runs quoted an overlapping span
  const cluster = (key) => {
    const groups = [];
    runs.forEach((r, i) =>
      r[key].forEach((s) => {
        const g = groups.find((x) => x.spans.some((y) => s.start < y.end && y.start < s.end));
        if (g) {
          g.spans.push(s);
          g.runs.add(i);
        } else groups.push({ spans: [s], runs: new Set([i]), explanation: s.explanation });
      })
    );
    return groups.filter((g) => g.runs.size >= majority).map((g) => ({ ...mergeSpans(g.spans, answer)[0], ...(g.explanation ? { explanation: g.explanation } : {}), votes: g.runs.size }));
  };

  const uncertainReasons = [];
  if (scoreMax - scoreMin > UNCERTAIN_RANGE) uncertainReasons.push(`Scoring runs disagreed: scores ranged ${scoreMin}–${scoreMax}.`);
  const split = kps.filter((k) => k.unresolved);
  if (split.length) uncertainReasons.push(`Interviewers disagreed on ${split.length === 1 ? 'a checkpoint' : `${split.length} checkpoints`}.`);
  const manipulationFlags = findExaminerDirectedText(answer);
  if (manipulationFlags.length) uncertainReasons.push(`The answer contains text addressed to the examiner ("${manipulationFlags[0]}"), which earns no marks; the score should be checked.`);

  const rep = runs.reduce((best, r) => (Math.abs(r.overall - score) < Math.abs(best.overall - score) ? r : best), runs[0]);
  const quoteStats = runs.reduce((t, r) => ({ returned: t.returned + r.quotes.returned, verified: t.verified + r.quotes.verified, fuzzy: t.fuzzy + r.quotes.fuzzy, dropped: t.dropped + r.quotes.dropped }), {
    returned: 0,
    verified: 0,
    fuzzy: 0,
    dropped: 0,
  });
  const { embedModel } = modelInfo();
  return {
    method: 'llm',
    rubric: HR_PROMPT_VERSION,
    keyPointsUsed: checkpoints,
    runs: runs.map(({ strengths, improvements, keyPoints, generic, concerns, ...r }) => ({ ...r, keyPoints: keyPoints.map(({ id, label }) => ({ id, label })) })),
    keyPoints: kps,
    genericSpans: cluster('generic'),
    concernSpans: cluster('concerns'),
    dimensions,
    score,
    scoreMin,
    scoreMax,
    uncertain: uncertainReasons.length > 0,
    uncertainReasons,
    confidence: scoringConfidence(runs),
    manipulationFlags,
    scriptSimilarity: similarity,
    scriptHint,
    quoteStats,
    feedback: { ai: { strengths: rep.strengths || [], improvements: rep.improvements || [] } },
    config: {
      runModels: Object.fromEntries(Object.entries(TASK_FOR_VARIANT).map(([v, t]) => [v, modelsForTask(t)[0]])),
      embedModel,
      promptVersion: HR_PROMPT_VERSION,
      temperature: RUN_TEMPERATURE,
      weights: HR_WEIGHTS,
      scriptHintAt: SCRIPT_HINT_AT,
    },
  };
}
