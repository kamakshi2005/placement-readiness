// Phase 3 — the shared item bank: writing new generic technical items (flash, one call per batch of
// up to 3 skills × 3 levels), a one-time quality check (lite), and picking an item for a student.
import mongoose from 'mongoose';
import Item from '../../models/Item.js';
import Answer from '../../models/Answer.js';
import { generateJSON } from '../llm.js';
import { isMultiPart } from '../questionGenerator.js';
import { BANK, DIFFICULTY_RUBRIC, LEVELS, MIN_KEY_POINTS } from '../../config/adaptive.js';
import { HINT_CHECK_RULES, hintLines, hintVerdictSchema, applyHintVerdicts } from '../followups/hints.js';

const rubricText = LEVELS.map((l) => `- ${l}: ${DIFFICULTY_RUBRIC[l]}`).join('\n');

/** Key points with ids; hints[i] (b2) belongs to keyPoints[i] */
export const keyPointsWithIds = (points, hints = []) =>
  (points || [])
    .map((k, i) => ({ text: String(k).trim(), hint: String(hints[i] || '').trim() }))
    .filter((k) => k.text)
    .map((k, i) => ({ id: `k${i + 1}`, text: k.text, ...(k.hint && { hint: k.hint }) }));

/**
 * Write one item per requested (skill, level) for up to BANK.skillsPerBatch skills — ONE flash call.
 * @param skills [{ skill, name, levels?: ['easy', …] (default all), avoid?: ['rejected question — reason'] }]
 */
export async function writeItems(skills) {
  const { data, meta } = await generateJSON({
    task: 'questions',
    temperature: 0.7,
    prompt: `You write interview questions for a question bank used to assess Indian MCA/B.Tech freshers.
For each skill below write exactly one question for EACH LEVEL LISTED for it, using this rubric (version ${BANK.rubricVersion}):
${rubricText}

Rules:
- Generic questions about the skill itself: no company, no candidate's resume or projects.
- Exactly ONE question, ending with a single "?". Never join two questions with "and"/"or". Under 45 words.
- Answerable in writing in plain sentences. Do NOT ask the candidate to write code.
- referenceAnswer: what a strong fresher would say (80-150 words), correct and complete.
- keyPoints: short points a good answer must cover, the MOST IMPORTANT FIRST: 3-5 for easy, 4-6 for medium and
  hard. Each is a distinct idea; for medium and hard include the HOW or WHY (a mechanism, reason or trade-off),
  not only facts to name.
- hints: one hint per key point, same order (max 25 words each), shown to a student who missed that point
  before a second attempt: point to the CONCEPT or the STEP to think about, in plain technical words, WITHOUT
  stating the point, its answer or the specific term/fact it is about. No metaphors or analogies.
  Good: "Think about what happens to the user's session data when the server process restarts."
  Good: "Consider what the image contains besides your application code."
  Bad (metaphor, too vague): "Think of a self-contained moving box holding everything needed."
  Bad (gives it away): "Sessions are lost on restart unless you store them in Redis."

Skills (use these exact ids) and the levels needed:
${skills
  .map((s) => {
    const avoid = (s.avoid || []).slice(0, 6);
    return `${s.skill}: ${s.name}, levels: ${(s.levels || LEVELS).join(', ')}${
      avoid.length ? `\n  Earlier questions REJECTED by the reviewer (do not repeat them or their topic at that level):\n${avoid.map((a) => `  - ${a}`).join('\n')}` : ''
    }`;
  })
  .join('\n')}`,
    schema: {
      type: 'OBJECT',
      properties: {
        items: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              skill: { type: 'STRING' },
              level: { type: 'STRING', enum: LEVELS },
              question: { type: 'STRING' },
              referenceAnswer: { type: 'STRING' },
              keyPoints: { type: 'ARRAY', items: { type: 'STRING' } },
              hints: { type: 'ARRAY', items: { type: 'STRING' } },
            },
            required: ['skill', 'level', 'question', 'referenceAnswer', 'keyPoints', 'hints'],
          },
        },
      },
      required: ['items'],
    },
  });
  const wanted = new Map(skills.map((s) => [s.skill, s]));
  const seen = new Set();
  const items = [];
  for (const it of data.items || []) {
    const key = `${it.skill}|${it.level}`;
    const want = wanted.get(it.skill);
    if (!want || !(want.levels || LEVELS).includes(it.level) || seen.has(key) || !it.question?.trim()) continue;
    seen.add(key);
    items.push({
      skill: it.skill,
      name: wanted.get(it.skill).name,
      level: it.level,
      text: it.question.trim(),
      reference: { answer: String(it.referenceAnswer || '').trim(), keyPoints: keyPointsWithIds(it.keyPoints, it.hints) },
      promptVersion: BANK.promptVersion,
      rubricVersion: BANK.rubricVersion,
      model: meta.model,
      modelVersion: meta.modelVersion,
    });
  }
  return items;
}

/**
 * Combine the code check and the checker's verdict into the stored quality record.
 * An item passes only if it is one question (both checks), the checker reads the SAME level from
 * the rubric, the reference answer is correct, and it has at least MIN_KEY_POINTS[level] key points (Phase 7).
 * A level mismatch discards the item rather than relabelling it (see Decision log).
 */
export function judgeQuality(item, verdict, meta = {}) {
  const codeSingle = !isMultiPart(item.text);
  const singleQuestion = codeSingle && verdict?.singleQuestion !== false;
  const levelMatches = verdict?.level === item.level;
  const referenceOk = verdict?.referenceCorrect === true;
  const minKp = MIN_KEY_POINTS[item.level] ?? 3;
  const enoughKeyPoints = (item.reference?.keyPoints || []).length >= minKp;
  const notes = [
    !codeSingle && 'two-part question (code check)',
    verdict?.singleQuestion === false && 'two-part question (checker)',
    !levelMatches && `checker reads it as ${verdict?.level || '?'}, not ${item.level}`,
    !referenceOk && `reference answer problem: ${verdict?.note || 'not confirmed'}`,
    !enoughKeyPoints && `fewer than ${minKp} key points`,
  ].filter(Boolean);
  const passed = singleQuestion && levelMatches && referenceOk && enoughKeyPoints;
  return {
    passed,
    singleQuestion,
    levelMatches,
    checkerLevel: verdict?.level,
    referenceOk,
    notes: notes.join('; ') || verdict?.note || '',
    model: meta.model,
    modelVersion: meta.modelVersion,
    promptVersion: BANK.checkPromptVersion,
  };
}

/** One lite call checks a whole batch of new items (question, level, reference AND hint leaks). */
export async function checkItems(items) {
  const { data, meta } = await generateJSON({
    task: 'item_check',
    temperature: 0,
    prompt: `You review interview questions written for a fresher-level question bank. For each numbered item:
1. singleQuestion: is it exactly ONE question (not two questions joined together)?
2. level: which difficulty does the QUESTION match under this rubric?
${rubricText}
3. referenceCorrect: is the reference answer technically correct AND does it actually answer the question?
4. note: one short sentence explaining any problem (empty if none).
5. hints: ${HINT_CHECK_RULES}
Judge the level from what the question asks, not from any label. A leaking hint does not fail the question.

${items.map((it, i) => `${i}. Skill: ${it.name}\nQuestion: ${it.text}\nReference answer: ${it.reference.answer}\nHints:\n${hintLines(it) || '   (none)'}`).join('\n\n')}`,
    schema: {
      type: 'OBJECT',
      properties: {
        verdicts: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              index: { type: 'INTEGER' },
              singleQuestion: { type: 'BOOLEAN' },
              level: { type: 'STRING', enum: LEVELS },
              referenceCorrect: { type: 'BOOLEAN' },
              note: { type: 'STRING' },
              hints: hintVerdictSchema,
            },
            required: ['index', 'singleQuestion', 'level', 'referenceCorrect', 'note', 'hints'],
          },
        },
      },
      required: ['verdicts'],
    },
  });
  const byIndex = new Map((data.verdicts || []).map((v) => [v.index, v]));
  return items.map((it, i) => {
    const verdict = byIndex.get(i);
    const quality = judgeQuality(it, verdict, meta);
    // hints: leaking ones are rewritten by the checker (if the rewrite passes the code check) or dropped
    const { keyPoints, stats } = applyHintVerdicts(it.reference.keyPoints, verdict?.hints);
    return {
      ...it,
      reference: { ...it.reference, keyPoints },
      hints: {
        source: 'writer',
        promptVersion: BANK.promptVersion,
        model: it.model,
        modelVersion: it.modelVersion,
        check: { model: meta.model, modelVersion: meta.modelVersion, promptVersion: BANK.checkPromptVersion, ...stats },
        at: new Date(),
      },
      quality,
      active: quality.passed,
    };
  });
}

/**
 * Write + check + store items for these skills, but only the levels that have NO active item yet
 * (a batch used to rewrite all 3 levels and kept repeating rejected questions — wasted flash calls).
 * Recently rejected questions for those levels are passed to the writer as "do not repeat".
 * Returns { created, passed }.
 */
export async function addItemsForSkills(skills) {
  const needs = [];
  for (const s of skills) {
    const levels = [];
    for (const level of LEVELS) if (!(await Item.exists({ skill: s.skill, level, active: true }))) levels.push(level);
    if (!levels.length) continue;
    const rejected = await Item.find({ skill: s.skill, level: { $in: levels }, active: false }).sort({ createdAt: -1 }).limit(6).select('text level quality.notes').lean();
    needs.push({ ...s, levels, avoid: rejected.map((r) => `[${r.level}] ${r.text} — ${r.quality?.notes || 'rejected'}`) });
  }
  let created = 0;
  let passed = 0;
  for (let i = 0; i < needs.length; i += BANK.skillsPerBatch) {
    const batch = needs.slice(i, i + BANK.skillsPerBatch);
    const written = await writeItems(batch);
    if (!written.length) continue;
    const checked = await checkItems(written);
    await Item.insertMany(checked);
    created += checked.length;
    passed += checked.filter((c) => c.active).length;
    await markLessonCoverage([...new Set(checked.filter((c) => c.active).map((c) => c.skill))]);
  }
  return { created, passed };
}

/** Phase 8: new items on a skill that has a lesson are judged for lesson coverage (one lite call per skill).
 *  Best effort: an unjudged item simply stays unmarked (and is excluded from Phase 10 outcome questions). */
async function markLessonCoverage(skills) {
  if (!skills.length) return;
  const [{ default: Lesson, USABLE_STATUSES }, { judgeCoverage }] = await Promise.all([import('../../models/Lesson.js'), import('../teach/lessonWriter.js')]);
  const lessons = await Lesson.find({ skill: { $in: skills }, status: { $in: USABLE_STATUSES } }).lean();
  for (const l of lessons) {
    try {
      await judgeCoverage(l);
    } catch (err) {
      console.warn(`[lesson] coverage for ${l.skill} not judged: ${err.message}`);
    }
  }
}

/**
 * The best unused active item for a student: never one they already answered, never a near-duplicate
 * of a question whose answer they have seen; least-used first (spreads answer statistics), then oldest.
 * @param isSeenDuplicate (text) => boolean
 */
export async function pickItem({ userId, skill, level, excludeIds = [], isSeenDuplicate = () => false, excludeLessonCovered = false }) {
  const answered = await Answer.distinct('itemId', { user: userId, itemId: { $exists: true } });
  const exclude = [...answered, ...excludeIds].map((x) => new mongoose.Types.ObjectId(String(x)));
  // Phase 10 outcome questions: only items JUDGED as not covered by the skill's lesson (unjudged items are out too)
  const coverage = excludeLessonCovered ? { 'lessonCoverage.covered': false } : {};
  const candidates = await Item.find({ skill, level, active: true, _id: { $nin: exclude }, ...coverage })
    .select('+reference')
    .sort({ 'stats.n': 1, createdAt: 1 })
    .limit(20)
    .lean();
  return candidates.find((c) => !isSeenDuplicate(c.text)) || null;
}

/** Record a scored answer in the item's statistics */
export function recordItemAnswer(itemId, score) {
  return Item.updateOne({ _id: itemId }, { $inc: { 'stats.n': 1, 'stats.sumScore': score, 'stats.sumSqScore': score * score } });
}
