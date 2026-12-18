// Phase 9: HR questions personalised from the student's latest analysis, filled from fixed templates (D3: no AI).
// The templates themselves live in content/hr/questions.json (reviewed and approved with the question set).
// Sources: matched / partial resume skills, the JD title (role) and missing REQUIRED skills; an optional company
// name typed at the start of a session. Wording avoids "a"/"an" before a filled-in name so any skill or role
// reads correctly ("REST API", "C++", "CI/CD"). Templates and their checkpoints are part of the reviewed content.
//
// D1 (2026-12-18): the missing-skill question belongs to career-goals ONLY.

import { loadHrContent } from './content.js';

/** The templates (stored in content/hr/questions.json, so the question-set approval covers them) */
export const templates = (content = loadHrContent()) => content.questions.templates || [];

const fill = (t, v) => t.replaceAll('{skill}', v.skill ?? '').replaceAll('{role}', v.role ?? '').replaceAll('{company}', v.company ?? '');

/** A company or role name as typed: trimmed, plain characters only, ≤ 60 chars (it is shown in questions) */
export function cleanName(s) {
  const t = String(s || '')
    .replace(/[^\p{L}\p{N} &.,'()+#/-]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return t.length >= 2 ? t : '';
}

/**
 * All personalised questions for a student: [{ id, skill, text, checkpoints, template: { id, from, value } }].
 * @param analysis the latest analysis (results with jdSkill/status/importance, jdTitle) or null
 * @param company optional company name for this session
 */
export function personalisedQuestions(analysis, { company, content } = {}) {
  const out = [];
  const results = analysis?.results || [];
  const has = (r) => r?.jdSkill && String(r.jdSkill).trim();
  const matched = results.filter((r) => has(r) && (r.status === 'matched' || r.status === 'partial'));
  const missing = results.filter((r) => has(r) && r.status === 'missing' && r.importance === 'required');
  const role = cleanName(analysis?.jdTitle);
  const comp = cleanName(company);
  for (const t of templates(content)) {
    const values =
      t.from === 'matched_skill' ? matched.map((r) => ({ skill: r.jdSkill.trim() })) : t.from === 'missing_skill' ? missing.map((r) => ({ skill: r.jdSkill.trim() })) : t.from === 'jd_title' ? (role ? [{ role }] : []) : comp ? [{ company: comp }] : [];
    for (const v of values) {
      const value = v.skill || v.role || v.company;
      out.push({
        id: `${t.id}:${value.toLowerCase()}`,
        skill: t.skill,
        text: fill(t.text, v),
        checkpoints: t.checkpoints.map((c) => fill(c, v)),
        template: { id: t.id, from: t.from, value },
      });
    }
  }
  return out;
}
