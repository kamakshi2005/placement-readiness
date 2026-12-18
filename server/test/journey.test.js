// Phase 7 C4: journey aggregation (pure)
import test from 'node:test';
import assert from 'node:assert/strict';
import { roundSummary, readiness, notCountedText, technicalSkills, practiseNext, recentWins, buildJourney, nextStep } from '../src/services/journey.js';
import { masteryRange } from '../src/services/mastery/bkt.js';

const ev = (score, at = new Date(), extra = {}) => ({ score, weight: 0.95, level: 'medium', cap: 6, at, ...extra });
const sk = (skill, p, extra = {}) => ({ skill, name: skill, weight: 1, prior: 0.3, p, evidence: [], answers: 0, status: 'not_yet', ...extra });

test('round value = importance-weighted mean over ALL skills (unpractised at their starting estimate)', () => {
  const r = roundSummary([sk('a', 0.9, { weight: 2, answers: 2, evidence: [ev(90), ev(95)] }), sk('b', 0.3)], { seed: 's' });
  assert.ok(Math.abs(r.value - (2 * 0.9 + 0.3) / 3) < 1e-12);
  assert.equal(r.practised, 1);
  assert.equal(r.total, 2);
  assert.ok(r.range.low <= r.value + 0.2 && r.range.high >= r.range.low);
});

test('round range uses SHARED draws: one skill alone = that skill\'s own range; never the average of ranges', () => {
  const evidence = [ev(80), ev(40), ev(90)];
  const own = masteryRange(0.15, evidence, { seed: 'one' });
  const r = roundSummary([sk('x', 0.5, { prior: 0.15, evidence, answers: 3 })], { seed: 'one' });
  assert.ok(Math.abs(r.range.low - own.low) < 1e-12 && Math.abs(r.range.high - own.high) < 1e-12);
});

test('readiness counts only rounds with data and names the others', () => {
  const tech = { id: 'technical', summary: roundSummary([sk('a', 0.6, { answers: 1, evidence: [ev(70)] })], { seed: 't' }) };
  const apt = { id: 'aptitude', summary: { practised: 0 } };
  const hr = { id: 'hr', summary: { practised: 0 } };
  const r = readiness([apt, tech, hr]);
  assert.deepEqual(r.counted, ['technical']);
  assert.ok(Math.abs(r.value - tech.summary.value) < 1e-12);
  assert.equal(notCountedText(r.notCounted, { aptitude: 'Aptitude', hr: 'HR' }), "Aptitude and HR aren't attempted yet, so they aren't counted.");
  assert.equal(notCountedText(['hr'], { hr: 'HR' }), "HR isn't attempted yet, so it isn't counted.");
  assert.equal(readiness([apt, hr]).value, null);
});

test('technical round = the latest analysis\'s JD skills, required ×2, aliases merged, snapshot if practised', () => {
  const analysis = { results: [
    { jdSkill: 'Node.js', canonical: 'node.js', importance: 'required', status: 'matched' },
    { jdSkill: 'NodeJS', canonical: 'nodejs', importance: 'required', status: 'matched' },
    { jdSkill: 'Docker', canonical: 'docker', importance: 'nice_to_have', status: 'missing' },
  ] };
  const skills = technicalSkills(analysis, [{ skill: 'docker', name: 'docker', domain: 'technical', p: 0.4, prior: 0.15, answers: 2, evidence: [], status: 'developing' }]);
  assert.deepEqual(skills.map((s) => [s.skill, s.weight, s.p]), [['node.js', 2, 0.6], ['docker', 1, 0.4]]);
});

test('practise next: lowest first, mastered skipped, ties -> required technical first', () => {
  const list = practiseNext([
    { skill: 'apt', p: 0.2, domain: 'aptitude' },
    { skill: 'req', p: 0.2, domain: 'technical', importance: 'required' },
    { skill: 'm', p: 0.1, domain: 'technical', status: 'mastered' },
    { skill: 'hi', p: 0.9, domain: 'technical' },
  ]);
  assert.deepEqual(list.map((k) => k.skill), ['req', 'apt', 'hi']);
});

test('recent wins: up ≥ 15 points or mastered within 14 days; older evidence ignored', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  const recent = new Date('2026-12-10T12:00:00Z');
  const old = new Date('2026-11-01T12:00:00Z');
  const wins = recentWins([
    { skill: 'up', name: 'Up', p: 0.7, evidence: [{ at: recent, pBefore: 0.45 }] },
    { skill: 'small', name: 'Small', p: 0.5, evidence: [{ at: recent, pBefore: 0.4 }] },
    { skill: 'old', name: 'Old', p: 0.9, evidence: [{ at: old, pBefore: 0.1 }] },
    { skill: 'done', name: 'Done', p: 0.97, status: 'mastered', evidence: [{ at: recent, pBefore: 0.9 }] },
  ], now);
  assert.deepEqual(wins.map((w) => [w.skill, w.kind]), [['done', 'mastered'], ['up', 'up']]);
  assert.equal(wins[1].from, 0.45);
});

test('buildJourney: aptitude "coming soon" until Part D, readiness = Technical only, HR not yet', () => {
  const analysis = { _id: 'a1', matchScore: 66, results: [{ jdSkill: 'SQL', canonical: 'sql', importance: 'required', status: 'missing' }] };
  const j = buildJourney({ userId: 'u', analysis, aptitudeEnabled: false, snapshots: [{ skill: 'sql', name: 'SQL', domain: 'technical', prior: 0.15, p: 0.55, answers: 1, status: 'developing', evidence: [ev(85, new Date(), { pBefore: 0.15, pAfter: 0.55 })] }] });
  assert.deepEqual(j.rounds.map((r) => [r.id, r.status]), [['resume', 'done'], ['aptitude', 'coming_soon'], ['technical', 'in_progress'], ['hr', 'coming_soon']]);
  assert.deepEqual(j.readiness.counted, ['technical']);
  assert.equal(j.readiness.notCounted, "HR isn't attempted yet, so it isn't counted. Aptitude opens in the next update.");
  assert.equal(j.readiness.caption, "Based on Aptitude and Technical; your resume sets Technical's starting point.");
  assert.ok(!('evidence' in j.technical[0]) && !('perDraw' in j.rounds[2].summary)); // no raw logs in the payload
  assert.match(j.nextStep.text, /practise SQL; it's your lowest at 55%/);
});

test('buildJourney with aptitude open (Part D): aptitude round counted, shared-draw range, readiness = mean of both', () => {
  const analysis = { _id: 'a1', results: [{ jdSkill: 'SQL', canonical: 'sql', importance: 'required', status: 'missing' }] };
  const apt = { skill: 'aptitude:percentages', name: 'Percentages', domain: 'aptitude', prior: 0.2, p: 0.47, answers: 1, status: 'developing', evidence: [{ correct: true, level: 'medium', weight: 1, pBefore: 0.2, pAfter: 0.47, at: new Date() }] };
  const tech = { skill: 'sql', name: 'SQL', domain: 'technical', prior: 0.15, p: 0.55, answers: 1, status: 'developing', evidence: [ev(85, new Date(), { pBefore: 0.15, pAfter: 0.55 })] };
  const j = buildJourney({ userId: 'u', analysis, aptitudeEnabled: true, snapshots: [tech, apt] });
  const a = j.rounds.find((r) => r.id === 'aptitude');
  assert.equal(a.status, 'in_progress');
  assert.equal(a.summary.practised, 1);
  assert.equal(a.summary.total, 8);
  assert.ok(Math.abs(a.summary.value - (0.47 + 7 * 0.2) / 8) < 1e-9, 'unpractised topics count at the prior');
  assert.ok(a.summary.range.low < a.summary.value && a.summary.value < a.summary.range.high);
  assert.deepEqual(j.readiness.counted, ['aptitude', 'technical']);
  assert.ok(Math.abs(j.readiness.value - (a.summary.value + 0.55) / 2) < 1e-9);
  assert.equal(j.readiness.notCounted, "HR isn't attempted yet, so it isn't counted.");
});

test('next step: no analysis -> resume; nothing practised -> start technical; confirming first', () => {
  assert.equal(nextStep({ analysis: null, technical: [], aptitude: [] }).round, 'resume');
  assert.match(nextStep({ analysis: {}, technical: [sk('a', 0.3)], aptitude: [] }).text, /start Technical practice/);
  assert.match(nextStep({ analysis: {}, technical: [sk('a', 0.96, { status: 'confirming', answers: 3 })], aptitude: [] }).text, /confirming question on a/);
});
