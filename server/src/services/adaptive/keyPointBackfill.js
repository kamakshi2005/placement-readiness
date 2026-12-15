// Phase 7 (B2): older bank items with fewer key points than MIN_KEY_POINTS[level] get the missing ones added.
// Why: with 3 key points, naming each in one sentence gave full coverage (live test: 98/100 for 4 sentences).
// Same pattern as the hint back-fill (Phase 4): one lite model writes (task `hint`), the other checks (task
// `item_check`); a new key point is kept only if the checker confirms it is correct, already supported by the
// item's reference answer (so scoring stays consistent with the reference) and not a duplicate. Each new key
// point comes with a hint, leak-checked with the usual rules (applyHintVerdicts).
// Past answers are unaffected: every asked question stores its own copy of the key points.
import Item from '../../models/Item.js';
import { generateJSON } from '../llm.js';
import { MIN_KEY_POINTS } from '../../config/adaptive.js';
import { HINT_CHECK_RULES, hintVerdictSchema, applyHintVerdicts } from '../followups/hints.js';

// k1: the checker rejected 11 of 12 how/why proposals as "part of" an existing point; k2 defines distinct as
// "requires something the existing points do not" and asks for statements, not "Explain …" instructions
export const KEYPOINT_PROMPT_VERSION = 'k2';

/** How many key points this item is missing (0 = enough) */
export const missingKeyPoints = (item) => Math.max(0, (MIN_KEY_POINTS[item.level] ?? 3) - (item.reference?.keyPoints || []).length);

/** Next free ids "k4", "k5", … after the item's existing ids */
export function nextIds(keyPoints, n) {
  const max = Math.max(0, ...(keyPoints || []).map((k) => Number(String(k.id).replace(/^k/, '')) || 0));
  return Array.from({ length: n }, (_, i) => `k${max + i + 1}`);
}

/**
 * Merge accepted key points into an item (pure; unit-tested).
 * @param proposals [{ text, hint }] in the writer's order, already given ids
 * @param verdicts  checker verdicts by id: { correct, supported, distinct, why }
 * @param hintVerdicts  checker hint verdicts [{ id, leaks, rewrite }]
 */
export function mergeKeyPoints(item, proposals, verdicts, hintVerdicts) {
  const byId = new Map((verdicts || []).map((v) => [v.id, v]));
  const accepted = [];
  const rejected = [];
  for (const p of proposals) {
    const v = byId.get(p.id);
    const why = !v ? 'not judged' : !v.correct ? 'not correct' : !v.supported ? 'not in the reference answer' : !v.distinct ? 'duplicate' : null;
    if (why) rejected.push({ text: p.text, why: v?.why ? `${why}: ${v.why}` : why });
    else accepted.push(p);
  }
  const keep = accepted.slice(0, missingKeyPoints(item)); // never more than needed
  const { keyPoints: checked } = applyHintVerdicts(keep, hintVerdicts);
  return { keyPoints: [...item.reference.keyPoints, ...checked], added: checked.map((k) => k.id), rejected };
}

/** Back-fill one batch of items (≤ 8): 2 lite calls. Returns per item { before, after, added, rejected }. */
export async function backfillKeyPoints(items, { dryRun = false } = {}) {
  const todo = items.filter((it) => missingKeyPoints(it) > 0);
  if (!todo.length) return [];
  const { data, meta } = await generateJSON({
    task: 'hint',
    temperature: 0.3,
    prompt: `You improve interview questions in a fresher-level question bank. Each item below has too few key points
(the points a good answer must cover; they are used to score answers). For each item, propose the number of NEW
key points asked for (one extra as a spare is welcome):
- each must be a distinct idea that the REFERENCE ANSWER already states or clearly implies (do not add new facts);
- for medium and hard items prefer the HOW or WHY (a mechanism, reason or trade-off), not another fact to name;
- short (max 20 words), written as a STATEMENT of what a good answer says (not "Explain …" / "Describe …");
- it must require something the existing key points do not already require. The mechanism or reason BEHIND an
  existing point is welcome when that point only names a fact without its how/why.
For each new key point also write ONE hint (max 25 words) for a student who missed it: point to the CONCEPT or
STEP to think about WITHOUT stating the point or its specific term. No metaphors.

${todo
  .map(
    (it, i) =>
      `Item ${i} (${it.name || it.skill}, ${it.level}) — add ${missingKeyPoints(it)}\nQuestion: ${it.text}\nReference answer: ${it.reference.answer}\nExisting key points:\n${it.reference.keyPoints.map((k) => `  - ${k.text}`).join('\n')}`
  )
  .join('\n\n')}`,
    schema: {
      type: 'OBJECT',
      properties: {
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              index: { type: 'INTEGER' },
              keyPoints: { type: 'ARRAY', items: { type: 'OBJECT', properties: { text: { type: 'STRING' }, hint: { type: 'STRING' } }, required: ['text', 'hint'] } },
            },
            required: ['index', 'keyPoints'],
          },
        },
      },
      required: ['items'],
    },
  });
  const proposed = todo.map((it, i) => {
    const raw = ((data.items || []).find((x) => x.index === i)?.keyPoints || []).filter((k) => String(k.text || '').trim()).slice(0, missingKeyPoints(it) + 1);
    const ids = nextIds(it.reference.keyPoints, raw.length);
    return raw.map((k, j) => ({ id: ids[j], text: String(k.text).trim(), hint: String(k.hint || '').trim() }));
  });

  const check = await generateJSON({
    task: 'item_check',
    temperature: 0,
    prompt: `You review NEW key points proposed for interview questions (key points are what a good answer must cover).
For each new key point decide:
- correct: is it technically correct?
- supported: does the item's REFERENCE ANSWER already state or clearly imply it?
- distinct: would an answer have to say something the existing key points do not already require? A key point
  that asks for the mechanism or reason behind an existing point IS distinct when that point only states the fact;
  a rewording or a narrower restatement of an existing point is NOT distinct.
- why: one short reason if any of these is false (else "").
Then judge the hints: ${HINT_CHECK_RULES}

${todo
  .map(
    (it, i) =>
      `Item ${i}\nQuestion: ${it.text}\nReference answer: ${it.reference.answer}\nExisting key points:\n${it.reference.keyPoints.map((k) => `  - ${k.text}`).join('\n')}\nNEW key points:\n${proposed[i].map((k) => `  [${k.id}] ${k.text}\n        hint: ${k.hint}`).join('\n')}`
  )
  .join('\n\n')}`,
    schema: {
      type: 'OBJECT',
      properties: {
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              index: { type: 'INTEGER' },
              keyPoints: {
                type: 'ARRAY',
                items: {
                  type: 'OBJECT',
                  properties: { id: { type: 'STRING' }, correct: { type: 'BOOLEAN' }, supported: { type: 'BOOLEAN' }, distinct: { type: 'BOOLEAN' }, why: { type: 'STRING' } },
                  required: ['id', 'correct', 'supported', 'distinct', 'why'],
                },
              },
              hints: hintVerdictSchema,
            },
            required: ['index', 'keyPoints', 'hints'],
          },
        },
      },
      required: ['items'],
    },
  });

  const results = [];
  for (const [i, it] of todo.entries()) {
    const v = (check.data.items || []).find((x) => x.index === i);
    const merged = mergeKeyPoints(it, proposed[i], v?.keyPoints, v?.hints);
    const record = {
      promptVersion: KEYPOINT_PROMPT_VERSION,
      model: meta.model,
      modelVersion: meta.modelVersion,
      check: { model: check.meta.model, modelVersion: check.meta.modelVersion },
      before: it.reference.keyPoints.map((k) => k.text),
      added: merged.added,
      rejected: merged.rejected,
      at: new Date(),
    };
    if (!dryRun) await Item.updateOne({ _id: it._id }, { $set: { 'reference.keyPoints': merged.keyPoints, keyPointBackfill: record } });
    results.push({ _id: it._id, skill: it.skill, level: it.level, question: it.text, before: record.before, after: merged.keyPoints.map((k) => k.text), added: merged.added, rejected: merged.rejected, stillMissing: missingKeyPoints({ ...it, reference: { keyPoints: merged.keyPoints } }) });
  }
  return results;
}
