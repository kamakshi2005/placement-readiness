// Phase 9: HR guide cards (server/content/hr/cards/<skill>.json) and the standard question set
// (server/content/hr/questions.json), with their review state. Written in the repo (no AI); Kamakshi reads and
// approves each card herself (`npm run content:approve -- hr <id> --note "Read by Kamakshi on …"`). An approval
// stores a SHA-256 of everything a student reads; an edit afterwards makes the card unapproved again. The HR round
// opens only when all 8 cards AND the question set are approved (hrContentApproved).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { HR_SKILLS } from '../../config/domains.js';

export const HR_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../content/hr');
export const CARD_DIR = path.join(HR_DIR, 'cards');
export const QUESTIONS_FILE = path.join(HR_DIR, 'questions.json');

export function contentHash(doc) {
  const { review, ...content } = doc;
  return crypto.createHash('sha256').update(JSON.stringify(content)).digest('hex');
}
export const isApproved = (doc) => doc?.review?.status === 'approved' && doc.review.hash === contentHash(doc);

export const readCard = (id, dir = CARD_DIR) => JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'));
export const readQuestions = (file = QUESTIONS_FILE) => JSON.parse(fs.readFileSync(file, 'utf8'));

let cache = null;
/** { cards: Map id -> card, questions: { questions: [...], review } } (read once per process) */
export function loadHrContent() {
  if (!cache) cache = { cards: new Map(HR_SKILLS.map((s) => [s.id, readCard(s.id)])), questions: readQuestions() };
  return cache;
}
export const resetHrContentCache = () => (cache = null);

/** All 8 cards and the question set approved (and unchanged since) */
export function hrContentApproved(content = loadHrContent()) {
  return HR_SKILLS.every((s) => isApproved(content.cards.get(s.id))) && isApproved(content.questions);
}

/** What the client gets for a card (no review internals) */
export function hrCardView(id, content = loadHrContent()) {
  const c = content.cards.get(id);
  if (!c) return null;
  const { review, ...rest } = c;
  return rest;
}

// ---------------- code checks ----------------
// Salary figures are not allowed anywhere (D9): a number next to a currency or pay word, or a pay word within a few
// words of a number. "six-week internship" or "two thousand items" are fine; "₹4", "4 LPA", "30k", "package of 6"
// are not.
const CURRENCY = /(₹|\brs\.?\s*\d|\binr\b|\brupees?\b|\blpa\b|\blakhs?\b|\blacs?\b|\bcrores?\b|\bctc\b|\bper annum\b|\b\d+(\.\d+)?\s*k\b)/i;
const PAY_WORD = /\b(salary|salaries|package|packages|pay|paid|stipend|offer|offers|offered|earn|earning|ctc|compensation|lpa|lakh|lakhs)\b/i;
const NUMBER = /\b\d[\d,.]*\b|\b(one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|hundred|thousand)\b/i;

/** Sentences that contain a salary figure (empty = fine) */
export function salaryFigures(text) {
  const hits = [];
  for (const s of String(text || '').split(/(?<=[.!?])\s+/)) {
    if (CURRENCY.test(s) && /\d/.test(s)) {
      hits.push(s);
      continue;
    }
    // a pay word and a number within 4 words of each other
    const words = s.split(/\s+/);
    const pay = words.map((w, i) => (PAY_WORD.test(w) ? i : -1)).filter((i) => i >= 0);
    const num = words.map((w, i) => (NUMBER.test(w) ? i : -1)).filter((i) => i >= 0);
    if (pay.some((p) => num.some((n) => Math.abs(n - p) <= 4))) hits.push(s);
  }
  return hits;
}

/** Every text field of a card or question set, flattened (for the checks) */
export function allTexts(obj) {
  const out = [];
  const walk = (v, key) => {
    if (['review', 'id', 'skill'].includes(key)) return;
    if (typeof v === 'string') out.push(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x));
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
  };
  walk(obj);
  return out;
}
const words = (t) => String(t || '').split(/\s+/).filter(Boolean).length;
const URL_RE = /https?:\/\/|www\./i;

/** Problems with one card (empty = fine) */
export function cardProblems(c, skill) {
  const p = [];
  if (!c) return ['missing card'];
  if (c.id !== skill.id) p.push(`id ${c.id} != ${skill.id}`);
  if (!c.title || !c.checking) p.push('missing title / checking');
  if (!c.structure?.name || !Array.isArray(c.structure.steps) || c.structure.steps.length < 3 || c.structure.steps.length > 5) p.push('structure must have 3-5 steps');
  for (const k of ['good', 'weak']) {
    const e = c[k];
    if (!e?.question || !e?.answer || !Array.isArray(e?.why) || e.why.length < 2) p.push(`${k} example needs a question, an answer and >= 2 reasons`);
  }
  if (!/fictional/i.test(c.good?.student || '')) p.push('the good example must be about a student labelled fictional');
  const [lo, hi] = skill.band;
  const gw = words(c.good?.answer);
  if (gw < lo * 0.6 || gw > hi) p.push(`good example ${gw} words (band ${lo}-${hi})`);
  if (!Array.isArray(c.mistakes) || c.mistakes.length < 2 || c.mistakes.length > 3) p.push('2-3 mistakes');
  if (!c.simpler?.text || !c.simpler?.example) p.push('missing "explained another way"');
  if (!c.honesty) p.push('missing the honesty rule');
  const texts = allTexts(c);
  if (texts.some((t) => URL_RE.test(t))) p.push('a URL in the card text');
  const money = texts.flatMap(salaryFigures);
  if (money.length) p.push(`salary figure: "${money[0]}"`);
  if (words(texts.join(' ')) > 900) p.push('card longer than 900 words');
  return p;
}

/** Problems with the question set (empty = fine) */
export function questionProblems(qs) {
  const p = [];
  const ids = new Set();
  for (const q of qs.questions || []) {
    if (ids.has(q.id)) p.push(`duplicate id ${q.id}`);
    ids.add(q.id);
    if (!HR_SKILLS.some((s) => s.id === q.skill)) p.push(`${q.id}: unknown skill ${q.skill}`);
    if (!q.text?.trim().endsWith('?') && !q.text?.trim().endsWith('.')) p.push(`${q.id}: text must end with ? or .`);
    if (!Array.isArray(q.checkpoints) || q.checkpoints.length < 3 || q.checkpoints.length > 4) p.push(`${q.id}: 3-4 checkpoints`);
    const money = allTexts(q).flatMap(salaryFigures);
    if (money.length) p.push(`${q.id}: salary figure "${money[0]}"`);
  }
  for (const s of HR_SKILLS) if ((qs.questions || []).filter((q) => q.skill === s.id).length < 4) p.push(`fewer than 4 questions for ${s.id}`);
  const FROM = { matched_skill: '{skill}', missing_skill: '{skill}', jd_title: '{role}', company: '{company}' };
  for (const t of qs.templates || []) {
    if (!HR_SKILLS.some((s) => s.id === t.skill)) p.push(`template ${t.id}: unknown skill ${t.skill}`);
    if (!FROM[t.from]) p.push(`template ${t.id}: unknown source ${t.from}`);
    else if (!t.text.includes(FROM[t.from])) p.push(`template ${t.id}: text does not use ${FROM[t.from]}`);
    const used = [...`${t.text} ${t.checkpoints.join(' ')}`.matchAll(/\{(\w+)\}/g)].map((m) => `{${m[1]}}`);
    if (used.some((u) => u !== FROM[t.from])) p.push(`template ${t.id}: placeholder other than ${FROM[t.from]}`);
    if (!Array.isArray(t.checkpoints) || t.checkpoints.length < 3 || t.checkpoints.length > 4) p.push(`template ${t.id}: 3-4 checkpoints`);
    if (t.from === 'missing_skill' && t.skill !== 'career-goals') p.push(`template ${t.id}: missing-skill questions belong to career-goals (D1)`);
    const money = [t.text, ...t.checkpoints].flatMap(salaryFigures);
    if (money.length) p.push(`template ${t.id}: salary figure "${money[0]}"`);
  }
  return p;
}
