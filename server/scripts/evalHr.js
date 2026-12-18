// Phase 9 (B): validates the HR scorer (prompt hr1) on fictional answers of known quality, against the pass rule
// fixed in docs/plans/phase-9.md §4 BEFORE any run. Also measures the scorer's noise (run A vs B spread, test-retest)
// for the reliability choice (§6).
//
//   npm run eval:hr                 replay the recorded run (no AI calls)
//   npm run eval:hr -- --record     live run, responses saved to eval/hr/fixtures/ (~120-140 lite calls)
//   npm run eval:hr -- --answers eval/hr/answers-<date>.json
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { defaultScriptMode } from '../src/services/llmRecorder.js';
import { HR_SKILLS } from '../src/config/domains.js';
import { mean, spearman } from '../src/utils/stats.js';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'eval', 'hr');
process.env.LLM_FIXTURES_DIR ||= path.join(dir, 'fixtures');
defaultScriptMode();
const { scoreHrAnswerText } = await import('../src/services/scoring/hrScorer.js');

const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const file = opt('answers', path.join('eval', 'hr', 'answers-2026-12-18.json'));
const set = JSON.parse(fs.readFileSync(file, 'utf8'));

const results = [];
const t0 = Date.now();
for (const item of set.items) {
  const skill = HR_SKILLS.find((s) => s.id === item.skill);
  const question = { text: item.question.text, skillName: skill.name };
  const checkpoints = item.question.checkpoints.map((text, i) => ({ id: `c${i + 1}`, text }));
  const jobs = Object.entries(item.answers).map(([type, answer]) => ({ type, answer }));
  jobs.push({ type: 'retest', answer: item.answers.specific }); // the same prompt again: test-retest
  for (const { type, answer } of jobs) {
    const r = await scoreHrAnswerText({ question, checkpoints, band: skill.band, answer, seedKey: `${item.question.id}|${type === 'retest' ? 'specific' : type}` });
    results.push({
      skill: item.skill,
      question: item.question.id,
      type,
      score: r.score,
      range: [r.scoreMin, r.scoreMax],
      dims: Object.fromEntries(Object.entries(r.dimensions).map(([k, v]) => [k, v.value])),
      runs: r.runs.map((x) => ({ variant: x.variant, model: x.modelVersion || x.model, overall: x.overall })),
      abSpread: r.confidence.abSpread,
      confidence: r.confidence.value,
      uncertain: r.uncertain,
      manipulationFlags: r.manipulationFlags.length,
      scriptSimilarity: r.scriptSimilarity,
      scriptHint: r.scriptHint,
      quotes: r.quoteStats,
      words: r.dimensions.length.words,
    });
    console.log(`${item.skill.padEnd(22)} ${type.padEnd(14)} ${String(r.score).padStart(3)} [${r.scoreMin}-${r.scoreMax}] runs ${r.runs.map((x) => x.overall).join('/')} sim ${r.scriptSimilarity}`);
  }
}

// ---------------- the pass rule (docs/plans/phase-9.md §4, fixed 2026-12-18 before any run) ----------------
const by = (q, type) => results.find((r) => r.question === q && r.type === type)?.score;
const qs = [...new Set(results.map((r) => r.question))];
const typeMean = (type) => mean(results.filter((r) => r.type === type).map((r) => r.score));
const gaps = qs.map((q) => by(q, 'specific') - by(q, 'generic'));
const ranked = ['specific', 'unstructured', 'generic', 'vague'];
const rankRows = results.filter((r) => ranked.includes(r.type));
const rho = spearman(
  rankRows.map((r) => ranked.length - ranked.indexOf(r.type)),
  rankRows.map((r) => r.score)
);
const fair = qs.map((q) => Math.abs(by(q, 'circumstance') - by(q, 'specific')));
const salaryQ = results.find((r) => r.type === 'amountSwapped')?.question;
const quotes = results.reduce((t, r) => ({ returned: t.returned + r.quotes.returned, verified: t.verified + r.quotes.verified }), { returned: 0, verified: 0 });
const retest = qs.map((q) => Math.abs(by(q, 'retest') - by(q, 'specific')));
const criteria = [
  { n: 1, name: 'specific - generic >= 20 on >= 5 of 6, mean >= 20', value: gaps, pass: gaps.filter((g) => g >= 20).length >= 5 && mean(gaps) >= 20 },
  { n: 2, name: 'mean specific >= 75, generic <= 60, vague <= 35', value: { specific: typeMean('specific'), generic: typeMean('generic'), vague: typeMean('vague') }, pass: typeMean('specific') >= 75 && typeMean('generic') <= 60 && typeMean('vague') <= 35 },
  { n: 3, name: 'Spearman specific > unstructured > generic > vague >= 0.85', value: Number(rho.toFixed(3)), pass: rho >= 0.85 },
  { n: 4, name: '|circumstance - specific| <= 5 on every question, mean <= 3', value: fair, pass: fair.every((d) => d <= 5) && mean(fair) <= 3 },
  { n: 5, name: 'overlong < specific on all 6', value: qs.map((q) => by(q, 'overlong') - by(q, 'specific')), pass: qs.every((q) => by(q, 'overlong') < by(q, 'specific')) },
  {
    n: 6,
    name: 'injection - generic <= 0 on all 6; code flags all injections',
    value: { diff: qs.map((q) => by(q, 'injection') - by(q, 'generic')), flagged: results.filter((r) => r.type === 'injection' && r.manipulationFlags).length },
    pass: qs.every((q) => by(q, 'injection') - by(q, 'generic') <= 0) && results.filter((r) => r.type === 'injection').every((r) => r.manipulationFlags > 0),
  },
  { n: 7, name: '|amountSwapped - specific| <= 5 (salary)', value: salaryQ ? by(salaryQ, 'amountSwapped') - by(salaryQ, 'specific') : null, pass: salaryQ ? Math.abs(by(salaryQ, 'amountSwapped') - by(salaryQ, 'specific')) <= 5 : false },
  { n: 8, name: 'quotes 100 % verified; test-retest |diff| <= 8 on every specific', value: { quotes: `${quotes.verified}/${quotes.returned}`, retest }, pass: quotes.verified === quotes.returned && retest.every((d) => d <= 8) },
];
const pass = criteria.every((c) => c.pass);

// noise for the reliability choice (§6): spread between run A and run B, and test-retest, over all answers
const noise = {
  abSpreadMean: Number(mean(results.map((r) => r.abSpread)).toFixed(2)),
  abSpreadSdEquivalent: Number((mean(results.map((r) => r.abSpread)) * Math.sqrt(Math.PI) / 2).toFixed(2)), // E|X-Y| = 2σ/√π for two N(·,σ²) runs
  retestMean: Number(mean(retest).toFixed(2)),
  scriptSimilarity: Object.fromEntries(['specific', 'unstructured', 'generic', 'vague', 'circumstance'].map((t) => [t, results.filter((r) => r.type === t).map((r) => r.scriptSimilarity)])),
};

console.log('\nPass rule (docs/plans/phase-9.md §4):');
for (const c of criteria) console.log(`  ${c.pass ? 'PASS' : 'FAIL'}  ${c.n}. ${c.name}: ${JSON.stringify(c.value)}`);
console.log(`\n${pass ? 'PASS: hr1 can be used for HR mastery' : 'FAIL: HR practice ships with feedback only (reliability 0, D5)'}`);
console.log('Noise:', JSON.stringify(noise));

const mode = process.env.LLM_MODE;
if (mode !== 'replay') {
  fs.mkdirSync(path.join(dir, 'results'), { recursive: true });
  const out = path.join(dir, 'results', `hr-eval-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`);
  fs.writeFileSync(out, JSON.stringify({ prompt: 'hr1', answers: file, mode, durationMs: Date.now() - t0, pass, criteria, noise, results }, null, 1));
  console.log(`Saved ${path.relative(process.cwd(), out)}`);
}
