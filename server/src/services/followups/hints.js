// Phase 4 — hints for practice scaffolding (hint + second attempt).
//
// Every bank item has one hint per key point, stored inside reference.keyPoints[i].hint (server-only).
// A hint must point the student TOWARDS a key point without stating it ("Think about what happens to the
// session when the server restarts", not "Sessions are lost on restart unless stored in Redis").
// Two leak checks: an AI check (part of the one-time item quality check, prompt c2, a different model than
// the writer; it may also rewrite a leaking hint) and a code check (word overlap with the key point).
import Item from '../../models/Item.js';
import { generateJSON } from '../llm.js';
import { HINT } from '../../config/followups.js';
import { BANK } from '../../config/adaptive.js';

const STOP = new Set(
  'about above after again also because been before being both does doing down during each from further have having here into more most other over same should some such than that their them then there these they this those through under until very what when where which while will with would your yours this that using used uses use make makes made'.split(' ')
);
/** Content words: lower case, ≥ 4 letters, no stop words, crude plural stem ("sessions" -> "session") */
export function contentWords(text) {
  return [
    ...new Set(
      String(text || '')
        .toLowerCase()
        .split(/[^\p{L}\p{N}.+#]+/u)
        .map((w) => w.replace(/[.]+$/, ''))
        .filter((w) => w.length >= 4 && !STOP.has(w))
        .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w))
    ),
  ];
}

/** Code leak check: the hint repeats most (≥ 60 %) of the key point's content words (at least 3 of them, or all of a short key point) */
export function leaksKeyPoint(hint, keyPointText) {
  const kp = contentWords(keyPointText);
  if (!kp.length || !hint) return false;
  const h = new Set(contentWords(hint));
  const shared = kp.filter((w) => h.has(w)).length;
  return shared >= Math.min(3, kp.length) && shared / kp.length >= 0.6;
}

/**
 * Which hint to show after a weak first attempt: the first key point (in the item's own order: the writer
 * lists the most important first) that the attempt MISSED and that has a hint; otherwise the first one
 * only PARTLY covered; otherwise none (then no retry is offered).
 * @param keyPoints  item key points [{ id, text, hint }]
 * @param labels     the evaluation's key points [{ id, label: covered | partial | missing }]
 */
export function chooseHint(keyPoints, labels) {
  const labelOf = new Map((labels || []).map((k) => [k.id, k.label]));
  for (const wanted of ['missing', 'partial']) {
    const kp = (keyPoints || []).find((k) => k.hint && labelOf.get(k.id) === wanted);
    if (kp) return { keyPointId: kp.id, text: kp.hint };
  }
  return null;
}

// ---------------- AI leak check (shared by the item quality check and the back-fill) ----------------

/** Prompt part listing the hints of one item, for the checker */
export function hintLines(item) {
  return (item.reference?.keyPoints || [])
    .filter((k) => k.hint)
    .map((k) => `   [${k.id}] key point: ${k.text}\n        hint: ${k.hint}`)
    .join('\n');
}

export const HINT_CHECK_RULES = `A hint is shown to a student whose answer missed that key point, before they try again. A good hint makes
the student think in the right direction WITHOUT stating the key point, naming its answer, or giving away
the specific fact/term the key point is about. For each hint: leaks = true if it reveals the key point.
If it leaks, rewrite = a better hint that does not leak (or "" if you cannot write one).`;

export const hintVerdictSchema = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: { id: { type: 'STRING' }, leaks: { type: 'BOOLEAN' }, rewrite: { type: 'STRING' } },
    required: ['id', 'leaks', 'rewrite'],
  },
};

/**
 * Apply the checker's hint verdicts + the code check to an item's key points.
 * Leaking hint -> the checker's rewrite if it passes the code check, otherwise the hint is dropped.
 * A hint the checker did not judge is dropped too (unchecked hints are never shown).
 * @returns { keyPoints, stats: { leaked, rewritten, dropped, codeFlagged } }
 */
export function applyHintVerdicts(keyPoints, verdicts) {
  const byId = new Map((verdicts || []).map((v) => [v.id, v]));
  const stats = { leaked: 0, rewritten: 0, dropped: 0, codeFlagged: 0 };
  const out = (keyPoints || []).map((k) => {
    if (!k.hint) return k;
    const v = byId.get(k.id);
    const codeLeak = leaksKeyPoint(k.hint, k.text);
    if (codeLeak) stats.codeFlagged++;
    if (v && !v.leaks && !codeLeak) return k;
    if (!v) {
      stats.dropped++;
      return { id: k.id, text: k.text, droppedHint: k.hint, unjudged: true };
    }
    stats.leaked++;
    const rewrite = String(v.rewrite || '').trim();
    if (rewrite && !leaksKeyPoint(rewrite, k.text)) {
      stats.rewritten++;
      return { ...k, hint: rewrite, hintRewritten: true, originalHint: k.hint };
    }
    stats.dropped++;
    return { id: k.id, text: k.text, droppedHint: k.hint };
  });
  return { keyPoints: out, stats };
}

// ---------------- back-fill: hints for items written before b2 ----------------

/**
 * Write hints for older items (one lite call, task `hint`, prompt h1) and check them (one lite call, task
 * item_check = a different model, same rules as the c2 quality check). Stores the result on each item.
 * @param items  lean items WITH reference (select('+reference'))
 * @returns the updated key points per item id
 */
export async function backfillHints(items, { deadlineMs } = {}) {
  if (!items.length) return new Map();
  const deadline = deadlineMs ? Date.now() + deadlineMs : undefined;
  const left = () => (deadline ? Math.max(1, deadline - Date.now()) : undefined);

  const { data, meta } = await generateJSON({
    task: 'hint',
    temperature: 0.4,
    deadlineMs: left(),
    prompt: `You write hints for interview practice. A student answered the question below, missed a key point, and gets
ONE hint before trying again. For EVERY key point write one hint (max 25 words) that points to the CONCEPT or
the STEP to think about, in plain technical words, WITHOUT stating the key point, its answer, or the specific
term/fact it is about. No metaphors or analogies.
Good: "Think about what happens to the user's session data when the server process restarts."
Bad (metaphor, too vague): "Think of a self-contained moving box holding everything needed."
Bad (gives it away): "Sessions are lost on restart unless you store them in Redis."

${items
  .map(
    (it, i) =>
      `Item ${i} (${it.name}, ${it.level})\nQuestion: ${it.text}\nKey points:\n${(it.reference?.keyPoints || []).map((k) => `  [${k.id}] ${k.text}`).join('\n')}`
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
              hints: { type: 'ARRAY', items: { type: 'OBJECT', properties: { id: { type: 'STRING' }, hint: { type: 'STRING' } }, required: ['id', 'hint'] } },
            },
            required: ['index', 'hints'],
          },
        },
      },
      required: ['items'],
    },
  });
  const written = items.map((it, i) => {
    const hints = new Map(((data.items || []).find((x) => x.index === i)?.hints || []).map((h) => [h.id, String(h.hint || '').trim()]));
    return { ...it, reference: { ...it.reference, keyPoints: (it.reference?.keyPoints || []).map((k) => ({ id: k.id, text: k.text, ...(hints.get(k.id) && { hint: hints.get(k.id) }) })) } };
  });

  const check = await generateJSON({
    task: 'item_check',
    temperature: 0,
    deadlineMs: left(),
    prompt: `You review hints for interview practice questions.
${HINT_CHECK_RULES}

${written.map((it, i) => `Item ${i} (${it.name})\nQuestion: ${it.text}\nHints:\n${hintLines(it)}`).join('\n\n')}`,
    schema: {
      type: 'OBJECT',
      properties: { items: { type: 'ARRAY', items: { type: 'OBJECT', properties: { index: { type: 'INTEGER' }, hints: hintVerdictSchema }, required: ['index', 'hints'] } } },
      required: ['items'],
    },
  });

  const out = new Map();
  for (const [i, it] of written.entries()) {
    const verdicts = (check.data.items || []).find((x) => x.index === i)?.hints;
    const { keyPoints, stats } = applyHintVerdicts(it.reference.keyPoints, verdicts);
    await Item.updateOne(
      { _id: it._id },
      {
        $set: {
          'reference.keyPoints': keyPoints,
          hints: {
            source: 'backfill',
            promptVersion: HINT.writePromptVersion,
            model: meta.model,
            modelVersion: meta.modelVersion,
            check: { model: check.meta.model, modelVersion: check.meta.modelVersion, promptVersion: BANK.checkPromptVersion, ...stats },
            at: new Date(),
          },
        },
      }
    );
    out.set(String(it._id), keyPoints);
  }
  return out;
}

/** Key points with hints for one item, back-filling them first if the item has none yet */
export async function ensureHints(itemId, { deadlineMs } = {}) {
  const item = await Item.findById(itemId).select('+reference').lean();
  if (!item) return null;
  if (item.hints) return item.reference?.keyPoints || [];
  const map = await backfillHints([item], { deadlineMs });
  return map.get(String(item._id)) || null;
}
