// Phase 7: database parts: domain migration (idempotent), recompute keeps non-technical snapshots,
// PATCH /api/auth/me (name), GET /api/journey.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { startTestApp, stopTestApp, student } from './helpers/testApp.js';
import SkillMastery from '../src/models/SkillMastery.js';
import { migratePhase7 } from '../scripts/migratePhase7.js';
import { recomputeMastery } from '../src/services/mastery/masteryService.js';

let app;
before(async () => {
  app = await startTestApp();
});
after(stopTestApp);

test('migrate:phase7 sets domain=technical where missing and is safe to run again', async () => {
  const u = new mongoose.Types.ObjectId();
  await SkillMastery.collection.insertMany([
    { user: u, skill: 'docker', p: 0.4 },
    { user: u, skill: 'aptitude:percentages', domain: 'aptitude', p: 0.3 },
  ]);
  assert.equal((await migratePhase7()).snapshotsUpdated, 1);
  assert.equal((await migratePhase7()).snapshotsUpdated, 0);
  const docs = await SkillMastery.find({ user: u }).sort({ skill: 1 }).lean();
  assert.deepEqual(docs.map((d) => [d.skill, d.domain]), [['aptitude:percentages', 'aptitude'], ['docker', 'technical']]);
});

test('a technical recompute never deletes aptitude snapshots', async () => {
  const u = new mongoose.Types.ObjectId();
  await SkillMastery.collection.insertMany([
    { user: u, skill: 'old-technical', domain: 'technical', p: 0.4 },
    { user: u, skill: 'aptitude:averages', domain: 'aptitude', p: 0.5 },
  ]);
  await recomputeMastery(u, { domains: ['technical'] }); // no interview answers at all -> no technical evidence
  const left = await SkillMastery.find({ user: u }).lean();
  assert.deepEqual(left.map((d) => d.skill), ['aptitude:averages']);
});

test('PATCH /api/auth/me renames; empty names are refused', async () => {
  const { c } = await student(app, { name: 'Admin' });
  const r = await c.patch('/api/auth/me').send({ name: '  Kamala  ' });
  assert.equal(r.status, 200);
  assert.equal(r.body.user.name, 'Kamala');
  assert.equal((await c.patch('/api/auth/me').send({ name: '   ' })).status, 400);
  assert.equal((await c.get('/api/auth/me')).body.user.name, 'Kamala');
});

test('GET /api/journey: rounds, readiness and next step for a new student', async () => {
  const { c } = await student(app);
  const r = await c.get('/api/journey');
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.rounds.map((x) => x.id), ['resume', 'aptitude', 'technical', 'hr']);
  assert.equal(r.body.readiness.value, null);
  assert.equal(r.body.nextStep.round, 'resume');
  assert.equal(r.body.carefulNote, false);
});
