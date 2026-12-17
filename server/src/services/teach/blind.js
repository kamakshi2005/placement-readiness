// Phase 10 outcome check, built in Phase 8: a person scores a subset of outcome answers BLIND to the study arm,
// and their scores are compared with the AI scores per arm (does the AI over-score teach-first answers more?).
// Pure functions; scripts/studyBlindSheet.js and scripts/studyBlindCompare.js do the database and file work.
import { createHash } from 'crypto';
import { shuffled } from './assignment.js';
import { mean, spearman } from '../../utils/stats.js';

export const SHEET_COLUMNS = ['row_id', 'question', 'key_points', 'student_answer', 'human_score', 'human_notes'];
export const KEY_COLUMNS = ['row_id', 'answer_id', 'arm', 'skill', 'difficulty', 'ai_score', 'lesson_covered_ai', 'human_lesson_covered'];

/**
 * @param records [{ answerId, arm, skill, difficulty, question, keyPoints: [text], answer, aiScore, lessonCovered }]
 * @returns { sheet, key }: the sheet has NOTHING that reveals the arm (no arm, no lesson, no AI score, no skill
 *   order: rows are shuffled with the seed and get opaque ids); the key file links row ids back.
 */
export function buildBlindRows(records, seed) {
  const order = shuffled(records.map((r) => String(r.answerId)), seed);
  const byId = new Map(records.map((r) => [String(r.answerId), r]));
  const sheet = [];
  const key = [];
  order.forEach((id) => {
    const r = byId.get(id);
    const rowId = 'r' + createHash('sha256').update(`${seed}|${id}`).digest('hex').slice(0, 8);
    sheet.push({ row_id: rowId, question: r.question, key_points: r.keyPoints.map((k, i) => `${i + 1}. ${k}`).join('\n'), student_answer: r.answer || '', human_score: '', human_notes: '' });
    key.push({ row_id: rowId, answer_id: id, arm: r.arm, skill: r.skill, difficulty: r.difficulty, ai_score: r.aiScore, lesson_covered_ai: r.lessonCovered == null ? '' : r.lessonCovered ? 'yes' : 'no', human_lesson_covered: '' });
  });
  return { sheet, key };
}

const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

/** Human vs AI agreement per arm, from the filled sheet + the key file */
export function compareBlind(sheetRows, keyRows) {
  const human = new Map(sheetRows.map((r) => [r.row_id, num(r.human_score)]));
  const scored = keyRows.map((k) => ({ ...k, human: human.get(k.row_id), ai: num(k.ai_score) })).filter((k) => k.human != null && k.ai != null);
  const summary = (rows) => {
    const diff = rows.map((r) => r.ai - r.human);
    return {
      n: rows.length,
      meanHuman: round(mean(rows.map((r) => r.human))),
      meanAi: round(mean(rows.map((r) => r.ai))),
      meanAiMinusHuman: round(mean(diff)), // > 0: the AI scores more generously than the person
      meanAbsDiff: round(mean(diff.map(Math.abs))),
      spearman: rows.length >= 3 ? round(spearman(rows.map((r) => r.ai), rows.map((r) => r.human)), 3) : null,
    };
  };
  const arms = {};
  for (const arm of [...new Set(scored.map((r) => r.arm))].sort()) arms[arm] = summary(scored.filter((r) => r.arm === arm));
  const coverageChecked = keyRows.filter((k) => ['yes', 'no'].includes(k.human_lesson_covered) && ['yes', 'no'].includes(k.lesson_covered_ai));
  return {
    all: summary(scored),
    arms,
    // the question for Phase 10: is the AI's generosity bigger for teach-first answers?
    leniencyGap: arms.teach_first && arms.practice_only ? round(arms.teach_first.meanAiMinusHuman - arms.practice_only.meanAiMinusHuman) : null,
    unscored: keyRows.length - scored.length,
    coverageAgreement: coverageChecked.length ? { n: coverageChecked.length, agree: coverageChecked.filter((k) => k.human_lesson_covered === k.lesson_covered_ai).length } : null,
  };
}

const round = (x, d = 1) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : null);
