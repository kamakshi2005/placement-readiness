// Compares skill extraction on the lite models (the last resort during a flash outage, 2026-12-04)
// with flash (the normal model), on fictional inputs: eval/extraction/inputs.json.
//
//   npm run eval:extraction -- --live      (≈ 6 flash calls, fewer when cached; 12 lite; a few embeddings + judge)
//
// There is no hand-labelled extraction set, so flash is the REFERENCE (not the truth). Reported per input:
// - skills after canonical names (Module 2 alias map): lite vs flash precision / recall / F1;
// - JDs: share of shared skills with the same required / nice-to-have label;
// - per resume–JD pair: the match score the analysis would show with lite-extracted vs flash-extracted skills
//   (same matcher, embeddings and judge), which is what a user actually sees.
// Results: eval/extraction/results/extraction-<date>.json. Nothing is recorded as a fixture.
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { connectDB } from '../src/config/db.js';
import { defaultScriptMode } from '../src/services/llmRecorder.js';
import { extractResumeSkills, extractJdSkills, judgeBorderline } from '../src/services/skills.js';
import { matchSkills, computeScore } from '../src/services/matcher.js';
import { cachedEmbed } from '../src/services/aiCache.js';
import { getThresholds } from '../src/services/analysisService.js';
import { redactPII } from '../src/services/redact.js';
import { canonicalSkill } from '../src/services/skillNames.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const INPUTS = JSON.parse(fs.readFileSync(path.join(ROOT, 'eval', 'extraction', 'inputs.json'), 'utf8'));
const MODELS = { flash: null, 'lite-3.5': 'gemini-3.5-flash-lite', 'lite-3.1': 'gemini-3.1-flash-lite' }; // null = the task's normal model

if (!process.argv.includes('--live')) {
  console.log('This script calls the AI (≈ 6 flash + 12 lite requests). Run it with --live.');
  process.exit(0);
}
defaultScriptMode();

/** Run fn with the extraction task's first model set to `model` (null = normal) */
async function withModel(model, fn) {
  const before = process.env.GEMINI_MODEL_EXTRACTION;
  if (model) process.env.GEMINI_MODEL_EXTRACTION = model;
  else delete process.env.GEMINI_MODEL_EXTRACTION;
  try {
    return await fn();
  } finally {
    if (before === undefined) delete process.env.GEMINI_MODEL_EXTRACTION;
    else process.env.GEMINI_MODEL_EXTRACTION = before;
  }
}

const canon = (names) => [...new Set(names.map(canonicalSkill))];
function prf(pred, ref) {
  const p = new Set(pred), r = new Set(ref);
  const tp = [...p].filter((x) => r.has(x)).length;
  const precision = p.size ? tp / p.size : 1;
  const recall = r.size ? tp / r.size : 1;
  return {
    precision: +precision.toFixed(3),
    recall: +recall.toFixed(3),
    f1: +(precision + recall ? (2 * precision * recall) / (precision + recall) : 0).toFixed(3),
    onlyModel: [...p].filter((x) => !r.has(x)),
    onlyFlash: [...r].filter((x) => !p.has(x)),
  };
}

async function main() {
  if (!(await connectDB())) throw new Error('MONGO_URI is not set');
  const resumes = INPUTS.resumes.map((r) => ({ ...r, text: redactPII(r.text, { name: r.redactName }).text }));
  const out = { date: new Date().toISOString(), reference: 'flash (task default)', inputs: {}, pairs: [], summary: {} };

  // 1. extraction with every model
  const ext = {}; // ext[model][id] = { skills, importance?, modelVersion, cacheHit }
  for (const [label, model] of Object.entries(MODELS)) {
    ext[label] = {};
    for (const r of resumes) {
      const res = await withModel(model, () => extractResumeSkills(r.text));
      ext[label][r.id] = { raw: res.skills, skills: canon(res.skills), modelVersion: res.meta?.modelVersion, cacheHit: res.cacheHit };
    }
    for (const j of INPUTS.jds) {
      const res = await withModel(model, () => extractJdSkills(j.text));
      const imp = Object.fromEntries(res.skills.map((s) => [canonicalSkill(s.name), s.importance]));
      ext[label][j.id] = { raw: res.skills, skills: Object.keys(imp), importance: imp, modelVersion: res.meta?.modelVersion, cacheHit: res.cacheHit };
    }
    console.log(`${label}: extracted (${Object.values(ext[label]).filter((x) => x.cacheHit).length} from cache)`);
  }

  // 2. per input: lite vs flash
  for (const id of Object.keys(ext.flash)) {
    out.inputs[id] = { flash: { skills: ext.flash[id].skills, modelVersion: ext.flash[id].modelVersion } };
    for (const label of Object.keys(MODELS).filter((l) => l !== 'flash')) {
      const e = ext[label][id];
      const row = { modelVersion: e.modelVersion, ...prf(e.skills, ext.flash[id].skills) };
      if (e.importance) {
        const shared = e.skills.filter((s) => s in ext.flash[id].importance);
        const same = shared.filter((s) => e.importance[s] === ext.flash[id].importance[s]).length;
        row.importanceAgreement = shared.length ? +(same / shared.length).toFixed(3) : null;
      }
      out.inputs[id][label] = row;
    }
  }

  // 3. downstream: the match score each model's skills would give (same matcher, embeddings, judge)
  const thresholds = getThresholds();
  for (let i = 0; i < Math.min(resumes.length, INPUTS.jds.length); i++) {
    const rid = resumes[i].id, jid = INPUTS.jds[i].id;
    const pair = { resume: rid, jd: jid };
    for (const label of Object.keys(MODELS)) {
      const results = await matchSkills({
        jdSkills: ext[label][jid].raw,
        resumeSkills: ext[label][rid].raw,
        embed: cachedEmbed,
        judge: judgeBorderline,
        thresholds,
      });
      pair[label] = { matchScore: computeScore(results), missing: results.filter((r) => r.status === 'missing').map((r) => r.jdSkill) };
    }
    out.pairs.push(pair);
  }

  // 4. summary per lite model
  for (const label of Object.keys(MODELS).filter((l) => l !== 'flash')) {
    const rows = Object.values(out.inputs).map((x) => x[label]);
    const mean = (k) => +(rows.reduce((a, r) => a + r[k], 0) / rows.length).toFixed(3);
    const imp = rows.filter((r) => r.importanceAgreement != null).map((r) => r.importanceAgreement);
    const diffs = out.pairs.map((p) => p[label].matchScore - p.flash.matchScore);
    out.summary[label] = {
      meanPrecision: mean('precision'),
      meanRecall: mean('recall'),
      meanF1: mean('f1'),
      meanImportanceAgreement: imp.length ? +(imp.reduce((a, b) => a + b, 0) / imp.length).toFixed(3) : null,
      matchScoreDiffs: diffs,
      maxAbsMatchScoreDiff: Math.max(...diffs.map(Math.abs)),
      modelVersions: [...new Set(rows.map((r) => r.modelVersion))],
    };
  }

  const dir = path.join(ROOT, 'eval', 'extraction', 'results');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `extraction-${out.date.slice(0, 10)}.json`);
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(JSON.stringify(out.summary, null, 2));
  for (const p of out.pairs) console.log(`${p.resume} × ${p.jd}: match ${Object.keys(MODELS).map((l) => `${l} ${p[l].matchScore}`).join(', ')}`);
  console.log(`Saved ${path.relative(ROOT, file)}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
