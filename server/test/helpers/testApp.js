// Phase 6 API tests: the real Express app against an in-memory MongoDB, with AI calls in replay mode
// (no API key, no Atlas, no quota). Each test file gets its own database server.
import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';

process.env.LLM_MODE = 'replay';
process.env.JWT_SECRET ||= 'test-secret-'.padEnd(48, 'x');
process.env.CLIENT_URL = 'http://localhost:5173';
process.env.RATE_LIMITS = 'off';
delete process.env.SIGNUP_CODE;

let mongod;

export async function startTestApp() {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  const { createApp } = await import('../../src/app.js');
  const { registerJobHandlers } = await import('../../src/services/jobs/handlers.js');
  registerJobHandlers();
  // build the unique indexes the app relies on (one in-progress interview, one active job per key, …)
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  return createApp();
}

export async function stopTestApp() {
  await mongoose.disconnect();
  await mongod?.stop();
}

/** A supertest agent that keeps cookies and sends the CSRF header, like the browser app */
export function client(app) {
  const agent = request.agent(app);
  const wrap = (method) => (url) => agent[method](url).set('X-Requested-With', 'fetch');
  return { get: (url) => agent.get(url), post: wrap('post'), put: wrap('put'), patch: wrap('patch'), delete: wrap('delete'), agent };
}

/** Sign up a student and return a logged-in client */
export async function student(app, { name = 'Test Student', email = `s${Date.now()}${Math.random().toString(16).slice(2, 6)}@example.test` } = {}) {
  const c = client(app);
  const r = await c.post('/api/auth/signup').send({ name, email, password: 'password123' });
  if (r.status !== 201) throw new Error(`signup failed: ${r.status} ${r.text}`);
  return { c, user: r.body.user, email };
}

/** Create an admin directly in the database and log in */
export async function admin(app) {
  const User = (await import('../../src/models/User.js')).default;
  const email = `admin${Date.now()}@example.test`;
  await User.create({ name: 'Admin', email, password: 'password123', role: 'admin' });
  const c = client(app);
  const r = await c.post('/api/auth/login').send({ email, password: 'password123' });
  if (r.status !== 200) throw new Error(`admin login failed: ${r.status}`);
  return { c, user: r.body.user };
}

/** A minimal analysis with two required skills (one missing, one matched) */
export async function makeAnalysis(userId) {
  const Analysis = (await import('../../src/models/Analysis.js')).default;
  return Analysis.create({
    user: userId,
    jdTitle: 'Test role',
    jdText: 'x'.repeat(200),
    resumeText: 'fictional resume text',
    jdSkills: [
      { name: 'Docker', importance: 'required' },
      { name: 'SQL', importance: 'required' },
    ],
    results: [
      { jdSkill: 'Docker', canonical: 'docker', importance: 'required', status: 'missing', method: 'exact' },
      { jdSkill: 'SQL', canonical: 'sql', importance: 'required', status: 'matched', method: 'exact' },
    ],
    matchScore: 50,
  });
}

/** Bank items: n per level for each skill (fictional, active, with key points) */
export async function makeItems(skills = ['docker', 'sql'], n = 3) {
  const Item = (await import('../../src/models/Item.js')).default;
  const docs = [];
  for (const skill of skills)
    for (const level of ['easy', 'medium', 'hard'])
      for (let i = 0; i < n; i++)
        docs.push({
          skill,
          name: skill,
          level,
          text: `Test question ${i + 1} about ${skill} at ${level} level number ${Math.random().toString(36).slice(2)}?`,
          reference: { answer: 'A reference answer.', keyPoints: [{ id: 'k1', text: 'point one' }, { id: 'k2', text: 'point two' }, { id: 'k3', text: 'point three' }] },
          active: true,
        });
  return Item.insertMany(docs);
}
