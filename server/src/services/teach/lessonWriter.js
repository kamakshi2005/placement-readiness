// Phase 8: lesson cards. Written ONCE per canonical skill by AI (flash, capped per day; lite past the cap or when
// flash is unavailable, flagged as backup model), checked by a lite model plus code rules, links checked by code
// (links.js), and every bank item of the skill judged lesson-covered or not (for the Phase 10 outcome questions).
// A lesson is shown only with status ai_checked (note "Written by AI and checked by a second model") or approved.
import Lesson, { USABLE_STATUSES } from '../../models/Lesson.js';
import Item from '../../models/Item.js';
import { generateJSON } from '../llm.js';
import { dayKey } from '../aiQuota.js';
import { TEACH } from '../../config/teach.js';
import { checkLinks, needsRecheck } from './links.js';
import { commonLinksFor } from './commonLinks.js';

const P = TEACH.prompts;
const words = (s) => String(s || '').split(/\s+/).filter(Boolean).length;
const URL_RE = /\bhttps?:\/\/|\bwww\.[a-z]/i;

export const LESSON_SCHEMA = {
  type: 'OBJECT',
  properties: {
    what: { type: 'STRING' },
    why: { type: 'STRING' },
    how: { type: 'ARRAY', items: { type: 'STRING' } },
    example: { type: 'OBJECT', properties: { kind: { type: 'STRING', enum: ['code', 'scenario'] }, language: { type: 'STRING' }, text: { type: 'STRING' } }, required: ['kind', 'text'] },
    mistakes: { type: 'ARRAY', items: { type: 'STRING' } },
    simpler: { type: 'OBJECT', properties: { text: { type: 'STRING' }, example: { type: 'STRING' } }, required: ['text', 'example'] },
    links: { type: 'ARRAY', items: { type: 'OBJECT', properties: { url: { type: 'STRING' } }, required: ['url'] } },
  },
  required: ['what', 'why', 'how', 'example', 'mistakes', 'simpler', 'links'],
};

export function lessonPrompt({ name, notes }) {
  return `You write a short lesson card that teaches one technical skill to an Indian MCA/B.Tech fresher who has
NOT learned it yet, before they practise interview questions on it. Skill: "${name}".

Write in plain, simple English (short sentences, define every term the first time). Fresher level: the core idea and
how it is used in a job, not advanced internals. Be factually correct; if unsure about a detail, leave it out.
- what: what it is, 2-3 sentences.
- why: why it matters in a developer's job, 1-2 sentences.
- how: 3-5 short points on how it works or how it is used (one idea each, max 30 words each).
- example: ONE small example. kind "code" (max 12 lines, with language) or "scenario" (a concrete situation,
  max 80 words). It must match the points above and be correct exactly as written: a code example states the
  setup it assumes in a first comment line (e.g. "# inside an existing repository with a remote called origin")
  and never skips a step a beginner would need.
- mistakes: 1-2 common beginner mistakes, each with what to do instead.
- simpler: the same core idea "explained another way" for a student who scored low after reading the card.
  text (max 80 words): first state the core idea plainly in one short sentence, then walk through ONE concrete
  worked example step by step (what happens first, next, last). No jargon, NO metaphors or comparisons to
  everyday objects. example: that worked example in 1-3 sentences.
- links: up to 5 official documentation or well-known tutorial pages for learning "${name}" (MDN, the official
  docs, w3schools, geeksforgeeks and similar). Give exact URLs you are confident exist; they will be checked
  automatically and dropped if they do not load. Never put URLs anywhere else in the card.
Total length of what + why + how + mistakes + simpler: 200-350 words.${
    notes ? `\n\nA reviewer rejected the previous version for these reasons; fix them:\n${notes}` : ''
  }`;
}

/** Code rules every lesson must meet (the AI check is in addition to these) */
export function codeProblems(c) {
  const p = [];
  if (!c?.what || !c?.why) p.push('missing what/why');
  if (!Array.isArray(c?.how) || c.how.length < 3 || c.how.length > 5) p.push('how must have 3-5 points');
  if (!Array.isArray(c?.mistakes) || c.mistakes.length < 1 || c.mistakes.length > 2) p.push('mistakes must have 1-2 entries');
  if (!c?.example?.text) p.push('missing example');
  if (!c?.simpler?.text || !c?.simpler?.example) p.push('missing the simpler explanation');
  const total = words(c?.what) + words(c?.why) + (c?.how || []).reduce((s, x) => s + words(x), 0) + (c?.mistakes || []).reduce((s, x) => s + words(x), 0) + words(c?.simpler?.text);
  if (total < 120 || total > 450) p.push(`length ${total} words (expected 120-450)`);
  const texts = [c?.what, c?.why, ...(c?.how || []), ...(c?.mistakes || []), c?.simpler?.text, c?.simpler?.example];
  if (texts.some((t) => URL_RE.test(t || ''))) p.push('a URL inside the lesson text (links belong in "links" only)');
  if (c?.example?.kind === 'code' && String(c.example.text).split('\n').length > 14) p.push('code example longer than 14 lines');
  return p;
}

export const CHECK_SCHEMA = {
  type: 'OBJECT',
  properties: {
    correct: { type: 'BOOLEAN' },
    onSkill: { type: 'BOOLEAN' },
    fresherLevel: { type: 'BOOLEAN' },
    exampleConsistent: { type: 'BOOLEAN' },
    simplerSameIdea: { type: 'BOOLEAN' },
    problems: { type: 'ARRAY', items: { type: 'STRING' } },
  },
  required: ['correct', 'onSkill', 'fresherLevel', 'exampleConsistent', 'simplerSameIdea', 'problems'],
};

export function checkPrompt({ name, content }) {
  return `You are a strict technical reviewer. Check this lesson card that teaches "${name}" to a fresher.
Answer each question with true or false and list every concrete problem (empty list if none):
- correct: every statement and the example are factually correct (no wrong claims, no outdated or invented APIs).
- onSkill: it teaches "${name}" itself, not a different skill.
- fresherLevel: plain words, terms explained, not advanced internals.
- exampleConsistent: the example matches the explanation and would work / makes sense as written.
- simplerSameIdea: the "simpler" part explains the SAME core idea more simply: it states the idea plainly and
  then walks through ONE concrete example of the real thing. A step-by-step workflow or a small real scenario
  counts; code is NOT required. false only if it explains a different idea, or relies on a metaphor or everyday
  comparison instead of the real thing.

Lesson card (JSON):
${JSON.stringify(content, null, 1)}`;
}

/** Verdict = the AI's five answers AND no code problems */
export function judgeCheck(verdict, content) {
  const code = codeProblems(content);
  const ai = ['correct', 'onSkill', 'fresherLevel', 'exampleConsistent', 'simplerSameIdea'].filter((k) => verdict?.[k] !== true);
  const passed = !code.length && !ai.length;
  const notes = [...code, ...ai.map((k) => `reviewer: ${k} = false`), ...(verdict?.problems || [])].join('; ');
  return { passed, notes };
}

/** How many lessons flash has written today (Pacific day): the cap TEACH.flashLessonsPerDay */
export async function flashLessonsToday(now = new Date()) {
  const since = new Date(now.getTime() - 30 * 3600 * 1000);
  // by writtenAt (when the AI wrote the text): edits, approvals and link checks must not count
  const recent = await Lesson.find({
    'writer.task': 'lesson',
    'writer.lastResort': { $ne: true },
    $or: [{ writtenAt: { $gte: since } }, { writtenAt: { $exists: false }, createdAt: { $gte: since } }],
  })
    .select('writtenAt createdAt')
    .lean();
  const today = dayKey(now);
  return recent.filter((l) => dayKey(l.writtenAt || l.createdAt) === today).length;
}

/** Write + check (one rewrite with the reviewer's notes). @returns { content, writer, check, linkCandidates } */
export async function writeAndCheck({ skill, name, preferLite = false }) {
  let notes = '';
  let last;
  for (let attempt = 1; attempt <= 2; attempt++) {
    const task = preferLite ? 'lesson_lite' : 'lesson';
    const w = await generateJSON({ task, prompt: lessonPrompt({ name, notes }), schema: LESSON_SCHEMA, temperature: 0.4 });
    const content = w.data;
    const c = await generateJSON({ task: 'lesson_check', prompt: checkPrompt({ name, content: { ...content, links: undefined } }), schema: CHECK_SCHEMA });
    const verdict = judgeCheck(c.data, content);
    last = {
      content,
      linkCandidates: (content.links || []).slice(0, 5).map((l) => ({ url: String(l.url || '').trim(), source: 'writer' })),
      writer: { model: w.meta.model, modelVersion: w.meta.modelVersion, promptVersion: P.lesson, task, lastResort: preferLite || !!w.meta.lastResort },
      check: { passed: verdict.passed, notes: verdict.notes, attempts: attempt, model: c.meta.model, modelVersion: c.meta.modelVersion, promptVersion: P.check },
    };
    if (verdict.passed) break;
    notes = verdict.notes;
  }
  return last;
}

const writing = new Map(); // skill -> promise (one write per skill at a time in this process)

/**
 * The lesson for a skill, writing it if needed. Returns a usable lesson (ai_checked / approved) or null
 * (check failed, flagged, or no write allowed). Never throws for AI problems: the student then practises
 * without a lesson.
 */
export async function ensureLesson({ skill, name }, { allowWrite = true, fetchImpl } = {}) {
  let lesson = await Lesson.findOne({ skill }).lean();
  if (!lesson && allowWrite) {
    if (!writing.has(skill)) {
      writing.set(
        skill,
        createLesson({ skill, name, fetchImpl })
          .catch((e) => {
            console.warn(`[lesson] ${skill}: ${e.message}`);
            return null;
          })
          .finally(() => writing.delete(skill))
      );
    }
    lesson = await writing.get(skill);
  }
  if (!lesson || !USABLE_STATUSES.includes(lesson.status)) return null;
  if ((lesson.links || []).some((l) => needsRecheck(l))) lesson = await recheckLinks(lesson, { fetchImpl });
  return lesson;
}

async function createLesson({ skill, name, fetchImpl, rewriteOf }) {
  const preferLite = (await flashLessonsToday()) >= TEACH.flashLessonsPerDay;
  const r = await writeAndCheck({ skill, name, preferLite });
  const links = await checkLinks([...r.linkCandidates, ...commonLinksFor(skill)], { skill, displayNames: [name], fetchImpl });
  const doc = {
    skill,
    name,
    status: r.check.passed ? 'ai_checked' : 'failed',
    content: r.content,
    links,
    writer: r.writer,
    check: r.check,
    writtenAt: new Date(),
  };
  let saved;
  if (rewriteOf) {
    saved = await Lesson.findOneAndUpdate(
      { _id: rewriteOf._id },
      { $set: { ...doc, approvedAt: null, flaggedReason: null, review: null, edited: null }, $inc: { version: 1 }, $push: { history: historyEntry(rewriteOf, 'rewrite') } }, { returnDocument: 'after' }).lean();
  } else {
    try {
      saved = (await Lesson.create(doc)).toObject();
    } catch (e) {
      if (e.code !== 11000) throw e;
      saved = await Lesson.findOne({ skill }).lean(); // written by another process meanwhile
    }
  }
  if (saved.status === 'ai_checked') await judgeCoverage(saved).catch((e) => console.warn(`[lesson] coverage ${skill}: ${e.message}`));
  return saved;
}

/** Rewrite an existing lesson (e.g. a backup-model one, by flash). Status goes back to ai_checked / failed. */
export async function rewriteLesson(lesson, { fetchImpl } = {}) {
  return createLesson({ skill: lesson.skill, name: lesson.name, fetchImpl, rewriteOf: lesson });
}

/** Re-run only the AI check (lite) on a FAILED lesson's stored content, e.g. after the check prompt changed.
 *  The content is unchanged, so no flash call; passes -> ai_checked (+ coverage). */
export async function recheckFailedLesson(lesson) {
  if (lesson.status !== 'failed') return lesson;
  const c = await generateJSON({ task: 'lesson_check', prompt: checkPrompt({ name: lesson.name, content: { ...lesson.content, links: undefined } }), schema: CHECK_SCHEMA });
  const verdict = judgeCheck(c.data, lesson.content);
  const check = { passed: verdict.passed, notes: verdict.notes, attempts: (lesson.check?.attempts || 0) + 1, model: c.meta.model, modelVersion: c.meta.modelVersion, promptVersion: P.check, recheckOf: lesson.check?.promptVersion };
  const saved = await Lesson.findOneAndUpdate({ _id: lesson._id, status: 'failed' }, { $set: { check, status: verdict.passed ? 'ai_checked' : 'failed' } }, { returnDocument: 'after' }).lean();
  if (saved?.status === 'ai_checked') await judgeCoverage(saved).catch((e) => console.warn(`[lesson] coverage ${saved.skill}: ${e.message}`));
  return saved;
}

export async function recheckLinks(lesson, { fetchImpl } = {}) {
  const links = await checkLinks(lesson.links.map((l) => ({ url: l.url, source: l.source })), { skill: lesson.skill, displayNames: [lesson.name], fetchImpl });
  return Lesson.findOneAndUpdate({ _id: lesson._id }, { $set: { links } }, { returnDocument: 'after' }).lean();
}

// ---------- lesson coverage of bank items (Phase 10 outcome questions exclude covered items) ----------
const COVERAGE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: { id: { type: 'STRING' }, taughtKeyPoints: { type: 'ARRAY', items: { type: 'STRING' } }, asExample: { type: 'BOOLEAN' } },
        required: ['id', 'taughtKeyPoints', 'asExample'],
      },
    },
  },
  required: ['items'],
};

export function coveragePrompt(lesson, items) {
  return `A student read the lesson card below, then may be asked the interview questions listed after it.
For EACH question decide which of its key points the lesson TEACHES (states or explains it, so a student could
answer that point by recalling the lesson), and whether the question is essentially the lesson's own example
(asExample). Be strict: a key point the lesson only mentions in passing without the needed content is NOT taught.

Lesson card on "${lesson.name}":
${JSON.stringify(lesson.content, null, 1)}

Questions (use these exact ids; key point ids in brackets):
${items.map((it, i) => `q${i + 1}: ${it.text}\n${(it.reference?.keyPoints || []).map((k) => `  [${k.id}] ${k.text}`).join('\n')}`).join('\n')}`;
}

/** covered = the question is the lesson's example, or the lesson teaches at least half of its key points */
export function coverageVerdict(item, v) {
  const ids = new Set((item.reference?.keyPoints || []).map((k) => k.id));
  const taught = [...new Set((v?.taughtKeyPoints || []).filter((id) => ids.has(id)))];
  const asExample = !!v?.asExample;
  return { covered: asExample || (ids.size > 0 && taught.length * 2 >= ids.size), asExample, taughtKeyPoints: taught };
}

/** Judge every active item of the lesson's skill not yet judged for this lesson version (12 per lite call) */
export async function judgeCoverage(lesson) {
  const items = await Item.find({ skill: lesson.skill, active: true, $or: [{ 'lessonCoverage.lessonVersion': { $ne: lesson.version } }, { 'lessonCoverage.lesson': { $ne: lesson._id } }] })
    .select('+reference text')
    .lean();
  let judged = 0;
  for (let i = 0; i < items.length; i += 12) {
    const batch = items.slice(i, i + 12);
    const { data, meta } = await generateJSON({ task: 'lesson_coverage', prompt: coveragePrompt(lesson, batch), schema: COVERAGE_SCHEMA });
    // positional ids (q1, q2, …): database ids would change the prompt (and the replay key) on every run
    const byId = new Map((data.items || []).map((x) => [String(x.id), x]));
    await Promise.all(
      batch.map((it, k) => {
        const v = byId.get(`q${k + 1}`);
        if (!v) return null; // not judged: stays unmarked (treated as NOT covered is unsafe for Phase 10 -> excluded there too)
        judged++;
        return Item.updateOne(
          { _id: it._id },
          { $set: { lessonCoverage: { lesson: lesson._id, lessonVersion: lesson.version, ...coverageVerdict(it, v), model: meta.model, modelVersion: meta.modelVersion, promptVersion: P.coverage, at: new Date() } } }
        );
      })
    );
  }
  return { judged, of: items.length };
}

/** The current version of a lesson, as kept in its history when it is replaced */
export function historyEntry(l, replacedBy) {
  return {
    version: l.version,
    status: l.status,
    content: l.content,
    links: l.links,
    writer: l.writer,
    check: l.check,
    edited: l.edited,
    approvedAt: l.approvedAt,
    review: l.review,
    replacedAt: new Date(),
    replacedBy,
  };
}

const NOTES = {
  ai_checked: 'Written by AI and checked by a second model.',
  edited: 'Written by AI, checked by a second model and corrected by a reviewer.',
};

/** Lesson view for students: content + checked links only + provenance note. Never the candidates or check notes. */
export function lessonView(lesson, { visible }) {
  return {
    skill: lesson.skill,
    name: lesson.name,
    version: lesson.version,
    status: lesson.status,
    note: NOTES[lesson.status] || null,
    backupModel: !!lesson.writer?.lastResort,
    content: lesson.content,
    links: visible(lesson.links),
  };
}
