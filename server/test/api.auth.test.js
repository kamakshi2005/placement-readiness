// Phase 6 API tests: auth (cookie login, invite code, CSRF, roles), security middleware, delete my data
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { startTestApp, stopTestApp, client, student, admin, makeAnalysis } from './helpers/testApp.js';

let app;
before(async () => {
  app = await startTestApp();
});
after(stopTestApp);

test('health check answers without login', async () => {
  const r = await request(app).get('/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.database, 'connected');
  assert.ok(r.headers['x-content-type-options'], 'helmet headers are set');
  assert.equal(r.headers['x-powered-by'], undefined);
});

test('signup sets an httpOnly SameSite=Strict cookie and never returns the token or hash', async () => {
  const c = client(app);
  const r = await c.post('/api/auth/signup').send({ name: 'A', email: 'cookie@example.test', password: 'password123' });
  assert.equal(r.status, 201);
  assert.equal(r.body.token, undefined);
  assert.equal(r.body.user.password, undefined);
  assert.equal(r.body.user.role, 'student');
  const cookie = r.headers['set-cookie'].join(';');
  assert.match(cookie, /pr_token=/);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  const me = await c.get('/api/auth/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, 'cookie@example.test');
});

test('signup always creates a student, even if the body asks for admin', async () => {
  const c = client(app);
  const r = await c.post('/api/auth/signup').send({ name: 'B', email: 'sneaky@example.test', password: 'password123', role: 'admin' });
  assert.equal(r.body.user.role, 'student');
});

test('login: wrong password and unknown email give the same answer; logout clears the cookie', async () => {
  const { email } = await student(app);
  const c = client(app);
  const bad = await c.post('/api/auth/login').send({ email, password: 'wrong-password' });
  const none = await c.post('/api/auth/login').send({ email: 'nobody@example.test', password: 'wrong-password' });
  assert.equal(bad.status, 401);
  assert.equal(none.status, 401);
  assert.equal(bad.body.message, none.body.message);
  const ok = await c.post('/api/auth/login').send({ email, password: 'password123' });
  assert.equal(ok.status, 200);
  assert.equal((await c.get('/api/auth/me')).status, 200);
  await c.post('/api/auth/logout');
  assert.equal((await c.get('/api/auth/me')).status, 401);
});

test('no cookie / a forged token -> 401', async () => {
  assert.equal((await request(app).get('/api/analysis')).status, 401);
  const r = await request(app).get('/api/analysis').set('Cookie', 'pr_token=not-a-real-token');
  assert.equal(r.status, 401);
  // the old Bearer header is no longer accepted
  assert.equal((await request(app).get('/api/analysis').set('Authorization', 'Bearer abc')).status, 401);
});

test('invite code: required when SIGNUP_CODE is set, compared exactly', async () => {
  process.env.SIGNUP_CODE = 'let-me-in-2026';
  try {
    const c = client(app);
    assert.equal((await c.get('/api/auth/config')).body.inviteRequired, true);
    const none = await c.post('/api/auth/signup').send({ name: 'C', email: 'inv1@example.test', password: 'password123' });
    assert.equal(none.status, 403);
    const wrong = await c.post('/api/auth/signup').send({ name: 'C', email: 'inv2@example.test', password: 'password123', inviteCode: 'let-me-in' });
    assert.equal(wrong.status, 403);
    const ok = await c.post('/api/auth/signup').send({ name: 'C', email: 'inv3@example.test', password: 'password123', inviteCode: 'let-me-in-2026' });
    assert.equal(ok.status, 201);
  } finally {
    delete process.env.SIGNUP_CODE;
  }
});

test('CSRF: state-changing requests need the X-Requested-With header and an allowed Origin', async () => {
  const noHeader = await request(app).post('/api/auth/login').send({ email: 'a@example.test', password: 'x' });
  assert.equal(noHeader.status, 403);
  const evil = await request(app)
    .post('/api/auth/login')
    .set('X-Requested-With', 'fetch')
    .set('Origin', 'https://evil.example')
    .send({ email: 'a@example.test', password: 'x' });
  assert.equal(evil.status, 403);
  const good = await request(app)
    .post('/api/auth/login')
    .set('X-Requested-With', 'fetch')
    .set('Origin', 'http://localhost:5173')
    .send({ email: 'a@example.test', password: 'wrong-password' });
  assert.equal(good.status, 401); // got through the guard; just a wrong login
});

test('MongoDB operator injection in the body is rejected', async () => {
  const c = client(app);
  const r = await c.post('/api/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
  assert.equal(r.status, 400);
  const q = await c.get('/api/mastery?refresh[$gt]=0');
  assert.equal(q.status, 400);
});

test('admin routes: 403 for students, 200 for admins', async () => {
  const { c: s } = await student(app);
  const { c: a } = await admin(app);
  for (const path of ['/api/admin/users', '/api/admin/ai-usage', '/api/admin/item-stats', '/api/admin/jobs']) {
    assert.equal((await s.get(path)).status, 403, path);
    assert.equal((await a.get(path)).status, 200, path);
  }
});

test("students cannot read each other's analyses (same 404 as missing)", async () => {
  const one = await student(app);
  const two = await student(app);
  const analysis = await makeAnalysis(one.user._id);
  assert.equal((await one.c.get(`/api/analysis/${analysis._id}`)).status, 200);
  assert.equal((await two.c.get(`/api/analysis/${analysis._id}`)).status, 404);
  assert.equal((await two.c.get('/api/analysis/000000000000000000000000')).status, 404);
});

test('analysis upload validation: no file, not a PDF, fake PDF, short JD', async () => {
  const { c } = await student(app);
  const noFile = await c.post('/api/analysis').field('jdText', 'x'.repeat(200));
  assert.equal(noFile.status, 400);
  const txt = await c.post('/api/analysis').field('jdText', 'x'.repeat(200)).attach('resume', Buffer.from('hello'), { filename: 'r.txt', contentType: 'text/plain' });
  assert.equal(txt.status, 400);
  const fake = await c.post('/api/analysis').field('jdText', 'x'.repeat(200)).attach('resume', Buffer.from('not a pdf'), { filename: 'r.pdf', contentType: 'application/pdf' });
  assert.equal(fake.status, 400);
  assert.match(fake.body.message, /not a valid PDF/);
  const big = await c.post('/api/analysis').field('jdText', 'x'.repeat(200)).attach('resume', Buffer.alloc(2.5 * 1024 * 1024, 1), { filename: 'r.pdf', contentType: 'application/pdf' });
  assert.equal(big.status, 400);
  assert.match(big.body.message, /too large/);
});

test('delete my data: needs confirmation; removes analyses etc.; account optional', async () => {
  const { c, user } = await student(app);
  await makeAnalysis(user._id);
  assert.equal((await c.get('/api/analysis')).body.analyses.length, 1);
  assert.equal((await c.delete('/api/auth/me/data').send({})).status, 400);
  const keep = await c.delete('/api/auth/me/data').send({ confirm: 'DELETE' });
  assert.equal(keep.status, 200);
  assert.equal(keep.body.deleted.analyses, 1);
  assert.equal(keep.body.accountDeleted, false);
  assert.equal((await c.get('/api/analysis')).body.analyses.length, 0);
  const gone = await c.delete('/api/auth/me/data').send({ confirm: 'DELETE', deleteAccount: true });
  assert.equal(gone.body.accountDeleted, true);
  assert.equal((await c.get('/api/auth/me')).status, 401);
});
