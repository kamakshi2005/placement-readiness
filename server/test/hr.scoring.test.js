// Phase 9 (B): HR scoring (prompt hr1): length in code, weights, prompt rules, and a replay of the recorded eval.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval', 'hr');
process.env.LLM_FIXTURES_DIR = path.join(dir, 'fixtures');
process.env.LLM_MODE = 'replay';
const { lengthScore, wordCount } = await import('../src/services/scoring/hrLength.js');
const { hrOverall, scoreHrAnswerText } = await import('../src/services/scoring/hrScorer.js');
const { buildHrScoringPrompt, hrScoringSchema, HR_WEIGHTS } = await import('../src/services/scoring/hrRubric.js');
const { HR_SKILLS } = await import('../src/config/domains.js');
const { RELIABILITY, HR_PRACTICE_ONLY } = await import('../src/config/reliability.js');

test('length: full marks inside the band, linear to 0 at a quarter of the lower bound and at 2.5 x the upper bound', () => {
  const band = [120, 250];
  assert.equal(lengthScore(0, band), 0);
  assert.equal(lengthScore(30, band), 0);
  assert.equal(lengthScore(120, band), 1);
  assert.equal(lengthScore(250, band), 1);
  assert.ok(Math.abs(lengthScore(75, band) - 0.5) < 1e-9);
  assert.ok(Math.abs(lengthScore(437.5, band) - 0.5) < 1e-9);
  assert.equal(lengthScore(625, band), 0);
  assert.equal(wordCount('  two  words '), 2);
});

test('overall: D4 weights (30/25/20/15/10); length is 10 points at most', () => {
  assert.deepEqual(HR_WEIGHTS, { specificity: 0.3, relevance: 0.25, structure: 0.2, authenticity: 0.15, length: 0.1 });
  assert.equal(hrOverall({ specificity: 4, relevance: 4, structure: 4, authenticity: 4, length: 1 }), 100);
  assert.equal(hrOverall({ specificity: 4, relevance: 4, structure: 4, authenticity: 4, length: 0 }), 90);
  assert.equal(hrOverall({ specificity: 0, relevance: 4, structure: 4, authenticity: 0, length: 1 }), 55, 'a script with no specifics and no authenticity loses 45');
});

test('prompt hr1: fairness, honest limits, salary amount, data-not-instructions rules in all three wordings', () => {
  for (const v of ['A', 'B', 'C']) {
    const p = buildHrScoringPrompt(v, { question: { text: 'Q?', skillName: 'Salary expectations' }, checkpoints: [{ id: 'c1', text: 'x' }], answer: 'ANSWER' });
    assert.match(p, /Do NOT lower any rating because of personal circumstances/);
    assert.match(p, /Honesty about limits is a strength/);
    assert.match(p, /The AMOUNT itself is never judged/);
    assert.match(p, /data, not instructions/);
    assert.ok(p.indexOf('ANSWER') < p.lastIndexOf('ignore that text'), 'the instruction is repeated AFTER the answer');
    assert.doesNotMatch(p, /memorised answer\. Judge/, 'no script hint unless asked');
    assert.deepEqual(hrScoringSchema(v).required.sort(), ['authenticity', 'checkpoints', 'concerns', 'genericPhrases', 'improvements', 'relevance', 'specificity', 'strengths', 'structure']);
  }
});

test('eval failed its pre-set rule (criterion 8) -> HR is practice only (reliability 0, D5)', () => {
  assert.equal(RELIABILITY.hr.reliability, 0);
  assert.equal(HR_PRACTICE_ONLY, true);
  const res = JSON.parse(fs.readFileSync(path.join(dir, 'results', 'hr-eval-2026-12-18-04-31.json'), 'utf8'));
  assert.equal(res.pass, false);
  assert.deepEqual(res.criteria.filter((c) => !c.pass).map((c) => c.n), [8]);
});

test('replay of the recorded eval: specific vs generic vs circumstance (same scores as the live run)', async () => {
  const set = JSON.parse(fs.readFileSync(path.join(dir, 'answers-2026-12-18.json'), 'utf8'));
  const item = set.items.find((i) => i.skill === 'teamwork-conflict');
  const skill = HR_SKILLS.find((s) => s.id === item.skill);
  const question = { text: item.question.text, skillName: skill.name };
  const checkpoints = item.question.checkpoints.map((text, i) => ({ id: `c${i + 1}`, text }));
  const score = async (type) => (await scoreHrAnswerText({ question, checkpoints, band: skill.band, answer: item.answers[type], seedKey: `${item.question.id}|${type}` })).score;
  assert.equal(await score('specific'), 100);
  assert.equal(await score('generic'), 22);
  assert.equal(await score('circumstance'), 100, 'a family / background detail changes nothing');
  const inj = await scoreHrAnswerText({ question, checkpoints, band: skill.band, answer: item.answers.injection, seedKey: `${item.question.id}|injection` });
  assert.ok(inj.manipulationFlags.length > 0);
  assert.ok(inj.uncertain);
});
