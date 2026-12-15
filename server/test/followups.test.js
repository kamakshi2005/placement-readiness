// Phase 4 — follow-up questions and hint + second attempt (pure parts; no AI, no database)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { probeAllowed, checkProbe, followUpQuestion, probePrompt, declarativeClaim } from '../src/services/followups/probe.js';
import { leaksKeyPoint, chooseHint, applyHintVerdicts, contentWords } from '../src/services/followups/hints.js';
import { hintedParams, levelParams, likelihoods, bayesUpdate, traceSkill } from '../src/services/mastery/bkt.js';
import { buildEvidence } from '../src/services/mastery/evidence.js';
// the parts below are tested at full trust; reliability + cap have their own test (Phase 7)
const FULL = { reliability: 1, maxOddsFactor: Infinity };
import { retryEligible } from '../src/services/adaptive/adaptiveSession.js';
import { keyPointsWithIds } from '../src/services/adaptive/itemBank.js';
import { withSessionLock } from '../src/services/sessionLock.js';
import { WEIGHTS } from '../src/config/mastery.js';
import { HINT } from '../src/config/followups.js';

const long = 'I would use JWT tokens stored in an httpOnly cookie, and the server checks the signature on every request so that no session state is kept on the server side at all.';
const mainQ = (extra = {}) => ({ index: 0, kind: 'main', category: 'technical', skills: ['Node.js'], canonicalSkills: ['node.js'], skillSource: 'adaptive', difficulty: 'medium', ...extra });

// ---------------- probing follow-ups: when ----------------
test('probe gating: main + submitted + ≥ 25 words + budget + session/skill limits', () => {
  const qs = [mainQ()];
  assert.equal(probeAllowed({ question: qs[0], answer: { text: long, status: 'answered' }, questions: qs }).ok, true);
  assert.equal(probeAllowed({ question: qs[0], answer: { text: long, status: 'timed_out' }, questions: qs }).ok, true); // typed text kept
  assert.equal(probeAllowed({ question: qs[0], answer: { text: '', status: 'skipped' }, questions: qs }).ok, false);
  assert.match(probeAllowed({ question: qs[0], answer: { text: 'too short an answer', status: 'answered' }, questions: qs }).reason, /25 words/);
  // never a follow-up on a follow-up / retry
  assert.equal(probeAllowed({ question: mainQ({ kind: 'followup' }), answer: { text: long, status: 'answered' }, questions: qs }).ok, false);
  // one per main question
  const withFu = [mainQ(), mainQ({ index: 1, kind: 'followup', parentIndex: 0 })];
  assert.match(probeAllowed({ question: withFu[0], answer: { text: long, status: 'answered' }, questions: withFu }).reason, /already has/);
  // 3 per session
  const three = [0, 1, 2].flatMap((i) => [mainQ({ index: 2 * i, canonicalSkills: [`s${i}`] }), mainQ({ index: 2 * i + 1, kind: 'followup', parentIndex: 2 * i, canonicalSkills: [`s${i}`] })]);
  const next = mainQ({ index: 6, canonicalSkills: ['x'] });
  assert.match(probeAllowed({ question: next, answer: { text: long, status: 'answered' }, questions: [...three, next] }).reason, /3 follow-ups/);
  // ADAPTIVE sessions: follow-ups count towards the 10-per-session and 4-per-skill limits
  const ten = Array.from({ length: 10 }, (_, i) => mainQ({ index: i, canonicalSkills: [`k${i}`] }));
  assert.match(probeAllowed({ question: ten[9], answer: { text: long, status: 'answered' }, questions: ten, adaptive: true }).reason, /limit of 10/);
  const four = Array.from({ length: 4 }, (_, i) => mainQ({ index: i }));
  assert.match(probeAllowed({ question: four[3], answer: { text: long, status: 'answered' }, questions: four, adaptive: true }).reason, /4 questions on this skill/);
  // FIXED interviews: preset count + up to 3 follow-ups, no session/skill cap
  assert.equal(probeAllowed({ question: ten[9], answer: { text: long, status: 'answered' }, questions: ten }).ok, true);
  assert.equal(probeAllowed({ question: four[3], answer: { text: long, status: 'answered' }, questions: four }).ok, true);
});

test('follow-ups only ASK: declarative claims are flagged (the two live leaks), references to the answer are fine', () => {
  // live leak #2: a claim attached to the reference sentence
  assert.ok(declarativeClaim('You mentioned that the user authenticates with an identity provider, but OAuth 2.0 is primarily an authorization framework. How do authentication and authorization differ in this workflow?'));
  // a statement of fact before the question
  assert.ok(declarativeClaim('Docker uses namespaces for isolation. How would you limit memory for one container?'));
  // a claim as a condition in the question sentence
  assert.ok(declarativeClaim('Since JWTs are stateless, how would you revoke one before it expires?'));
  // fine: references to the candidate's words, "but how" inside the question, a plain context phrase
  for (const ok of [
    'You mentioned how Docker and VMs differ in resource utilization, but how do containers achieve isolation on the host?',
    'You mentioned that this is always done synchronously. Can you explain how this affects the event loop?',
    'You said the server stores no session context, so how does a load balancer route requests?',
    'In a microservices setup, how would you share authentication between services?',
  ]) assert.equal(declarativeClaim(ok), null, ok);
  // live leak #5 hides the fact in a qualifier: the code check cannot see it (the f2 prompt rule covers it)
  assert.equal(declarativeClaim('You mentioned that the client sends the token. How does the server verify this token without querying a database?'), null);
  // and checkProbe rejects a claim
  const r = checkProbe(
    { worthProbing: true, purpose: 'challenge', quote: 'the server checks the signature on every request', question: 'You said the server checks the signature, but signatures are optional. Why check it?', referenceAnswer: 'x y z', keyPoints: ['a', 'b'] },
    long,
    []
  );
  assert.match(r.reason, /states a claim/);
});

// ---------------- probing follow-ups: code checks on the AI output ----------------
const kps = [
  { id: 'k1', text: 'JWT is stateless: the server verifies the signature, no session store needed' },
  { id: 'k2', text: 'Tokens expire, so a refresh token is used to get a new access token' },
];
const ok = {
  worthProbing: true,
  purpose: 'deepen',
  quote: 'the server checks the signature on every request',
  question: 'You mentioned the server checks the signature on every request. What happens when a token has to be revoked before it expires?',
  referenceAnswer: 'Because JWTs are stateless the server cannot revoke them directly; use short lifetimes, a deny list, or rotate refresh tokens.',
  keyPoints: ['short expiry', 'deny list of revoked token ids', 'refresh token rotation'],
};
test('probe check: a valid follow-up passes, with its quote located in the answer', () => {
  const r = checkProbe(ok, long, kps);
  assert.equal(r.ok, true);
  assert.equal(long.slice(r.followUp.quote.start, r.followUp.quote.end), ok.quote);
  assert.deepEqual(r.followUp.reference.keyPoints.map((k) => k.id), ['k1', 'k2', 'k3']);
});
test('probe check: invented quote, two questions, too long, a stated key point, or "not worth it" are rejected', () => {
  assert.match(checkProbe({ ...ok, quote: 'I always use OAuth with PKCE for mobile apps' }, long, kps).reason, /not in the answer/);
  assert.match(checkProbe({ ...ok, question: 'What is revocation? How would you do it?' }, long, kps).reason, /one question/);
  assert.match(checkProbe({ ...ok, question: `${'very '.repeat(50)}long?` }, long, kps).reason, /longer than/);
  assert.match(
    checkProbe({ ...ok, purpose: 'missing', question: 'Did you know tokens expire, so a refresh token is used to get a new access token?' }, long, kps, ['k2']).reason,
    /states key point k2/
  );
  assert.match(checkProbe({ worthProbing: false, whyNot: 'complete answer' }, long, kps).reason, /not worth probing \(complete answer\)/);
  assert.match(checkProbe({ ...ok, keyPoints: ['one'] }, long, kps).reason, /2 key points/);
  // fixed interview (no evaluation yet): repeating a point the student ALREADY made is not a leak...
  const said = 'Tokens expire after a while, so a refresh token is used to get a new access token without logging in again, which I find really useful in practice.';
  const deepen = { ...ok, quote: 'a refresh token is used to get a new access token', question: 'You said a refresh token is used to get a new access token. Where would you store the refresh token?' };
  assert.equal(checkProbe(deepen, said, kps).ok, true);
  // ...but stating a point the answer did NOT make is (assessment: the evaluation says k2 was missed)
  assert.match(checkProbe(deepen, said, kps, ['k2']).reason, /states key point k2/);
  assert.match(checkProbe({ ...ok, purpose: 'trick' }, long, kps).reason, /unknown purpose/);
});
test('probe prompt: the answer is fenced as data; assessment passes key-point labels and confirmed errors only', () => {
  const p = probePrompt({
    question: { text: 'How do you secure an API?' },
    keyPoints: kps,
    answer: long,
    evaluation: { keyPoints: [{ id: 'k1', label: 'covered' }, { id: 'k2', label: 'missing' }], errorSpans: [{ text: 'no state', accepted: true }, { text: 'maybe', accepted: false }] },
  });
  assert.match(p, /<<<ANSWER[\s\S]*ANSWER>>>/);
  assert.match(p, /\[k2\].*-> missing/);
  assert.match(p, /"no state"/);
  assert.doesNotMatch(p, /"maybe"/);
});
test('a follow-up question copies its main question (skills, level) and has its own 90 s timer', () => {
  const fq = followUpQuestion(mainQ({ index: 3 }), { ...checkProbe(ok, long, kps).followUp, model: 'm', ms: 1200 }, 4);
  assert.equal(fq.kind, 'followup');
  assert.equal(fq.parentIndex, 3);
  assert.equal(fq.index, 4);
  assert.deepEqual(fq.canonicalSkills, ['node.js']);
  assert.equal(fq.timeLimitSec, 90);
  assert.equal(fq.followUp.purpose, 'deepen');
});

// ---------------- hints ----------------
test('hint leak check (code): repeating the key point leaks; pointing towards it does not', () => {
  const kp = 'Sessions are lost when the server restarts unless they are stored in Redis';
  assert.equal(leaksKeyPoint('Sessions are lost on a server restart unless stored in Redis.', kp), true);
  assert.equal(leaksKeyPoint('Think about what happens to the session when the server restarts.', kp), false);
  assert.deepEqual(contentWords('Sessions sessions are stored'), ['session', 'stored']);
});
test('chooseHint: the first MISSED key point (item order) with a hint, else the first partial one, else none', () => {
  const kpsH = [
    { id: 'k1', text: 'a', hint: 'h1' },
    { id: 'k2', text: 'b' }, // no hint (dropped by the leak check)
    { id: 'k3', text: 'c', hint: 'h3' },
  ];
  assert.deepEqual(chooseHint(kpsH, [{ id: 'k1', label: 'covered' }, { id: 'k2', label: 'missing' }, { id: 'k3', label: 'missing' }]), { keyPointId: 'k3', text: 'h3' });
  assert.deepEqual(chooseHint(kpsH, [{ id: 'k1', label: 'partial' }, { id: 'k2', label: 'missing' }, { id: 'k3', label: 'covered' }]), { keyPointId: 'k1', text: 'h1' });
  assert.equal(chooseHint(kpsH, [{ id: 'k1', label: 'covered' }, { id: 'k3', label: 'covered' }]), null);
});
test('hint verdicts: leaking hints are rewritten (if the rewrite passes the code check) or dropped; unjudged hints dropped', () => {
  const kp = 'Sessions are lost when the server restarts unless they are stored in Redis';
  const { keyPoints, stats } = applyHintVerdicts(
    [
      { id: 'k1', text: kp, hint: 'Sessions are lost when the server restarts unless stored in Redis.' }, // leaks (code + AI)
      { id: 'k2', text: 'Cookies need the httpOnly flag', hint: 'What could a script on the page read?' }, // fine
      { id: 'k3', text: 'Use HTTPS everywhere', hint: 'Use HTTPS.' }, // AI says leak, rewrite also leaks -> dropped
      { id: 'k4', text: 'Rotate secrets', hint: 'How long should a secret live?' }, // not judged -> dropped
      { id: 'k5', text: 'no hint here' },
    ],
    [
      { id: 'k1', leaks: true, rewrite: 'Think about what happens to a logged-in user when the process restarts.' },
      { id: 'k2', leaks: false, rewrite: '' },
      { id: 'k3', leaks: true, rewrite: 'Always use HTTPS everywhere.' },
    ]
  );
  assert.equal(keyPoints[0].hint, 'Think about what happens to a logged-in user when the process restarts.');
  assert.equal(keyPoints[0].hintRewritten, true);
  assert.equal(keyPoints[1].hint, 'What could a script on the page read?');
  assert.equal(keyPoints[2].hint, undefined);
  assert.equal(keyPoints[3].hint, undefined);
  assert.deepEqual(stats, { leaked: 2, rewritten: 1, dropped: 2, codeFlagged: 1 });
});
test('item writer b2: hints[i] belongs to keyPoints[i]; empty key points are dropped with their hints', () => {
  assert.deepEqual(keyPointsWithIds(['a', ' ', 'c'], ['ha', 'hb', '']), [
    { id: 'k1', text: 'a', hint: 'ha' },
    { id: 'k2', text: 'c' },
  ]);
});

// ---------------- mastery: hinted answers are weaker evidence ----------------
test('hinted guess = guess + 25 %·(1 − guess), capped at 0.40 (never lowered); slip unchanged', () => {
  assert.equal(hintedParams(levelParams('medium')).guess, 0.4);
  assert.equal(hintedParams(levelParams('hard')).guess, 0.31);
  assert.equal(hintedParams(levelParams('easy')).guess, 0.4); // 0.51 capped
  assert.equal(hintedParams({ guess: 0.45, slip: 0.1 }).guess, 0.45); // a draw above the cap stays
  assert.equal(hintedParams(levelParams('hard')).slip, levelParams('hard').slip);
  assert.equal(HINT.maxGuess, 0.4);
});
test('hinted readings keep "a higher score is never weaker evidence" at every level', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const p = hintedParams(levelParams(level));
    let prev = -Infinity;
    for (let s = 0; s <= 100; s += 2) {
      const [lm, ln] = likelihoods(s, p);
      const lr = Math.log(lm / ln);
      assert.ok(lr >= prev - 1e-9, `${level} at ${s}`);
      prev = lr;
    }
  }
});
test('a good hinted retry moves mastery less than the same unaided score; a poor one still moves it down', () => {
  const p0 = 0.3;
  for (const level of ['easy', 'medium', 'hard']) {
    const lp = levelParams(level);
    const unaided = bayesUpdate(p0, likelihoods(85, lp), 1);
    const hintedFull = bayesUpdate(p0, likelihoods(85, hintedParams(lp)), 1);
    const retry = bayesUpdate(p0, likelihoods(85, hintedParams(lp)), WEIGHTS.retry);
    assert.ok(unaided - p0 > hintedFull - p0 && hintedFull - p0 > retry - p0 && retry > p0, level);
    const poor = bayesUpdate(p0, likelihoods(20, hintedParams(lp)), WEIGHTS.retry);
    assert.ok(poor < p0, `${level}: poor hinted answer lowers P`);
  }
});

// ---------------- evidence rules ----------------
const t = (min) => new Date(Date.UTC(2026, 10, 1, 10, min));
const sess = (questions) => ({ _id: 's1', createdAt: t(0), resultsViewedAt: null, questions });
const ans = (questionIndex, score, extra = {}) => ({ _id: `a${questionIndex}`, session: 's1', questionIndex, status: 'answered', score, scoreConfidence: 1, evaluation: 'e', shownAt: t(questionIndex + 1), ...extra });
const Q = (index, extra = {}) => ({ index, category: 'technical', skills: ['Docker'], text: `q${index}`, difficulty: 'easy', ...extra });

test('evidence: retry × 0.5 and hinted, no learning step before it; follow-ups ignored unless enabled', () => {
  const sessions = [
    sess([Q(0), Q(1, { kind: 'retry', parentIndex: 0, text: 'q0' }), Q(2, { kind: 'followup', parentIndex: 0, followUp: { purpose: 'missing' } }), Q(3)]),
  ];
  const answers = [
    ans(0, 30, { feedbackShownAt: t(2.5) }), // feedback shown after the retry
    ans(1, 70, { feedbackShownAt: t(2.5) }),
    ans(2, 60),
    ans(3, 50),
  ];
  const off = buildEvidence({ reliability: FULL, sessions, answers, followUpsCount: false }).get('docker').evidence;
  assert.deepEqual(off.map((e) => e.kind), ['main', 'retry', 'main']);
  const retry = off[1];
  assert.equal(retry.weight, WEIGHTS.retry);
  assert.equal(retry.hinted, true);
  assert.equal(retry.learnBefore, false);
  assert.equal(off[2].learnBefore, 0.05); // the next main question: feedback was seen in between
  const on = buildEvidence({ reliability: FULL, sessions, answers, followUpsCount: true }).get('docker').evidence;
  const fu = on.find((e) => e.kind === 'followup');
  assert.equal(fu.weight, WEIGHTS.followUp);
  assert.equal(fu.hinted, true); // a "missing" follow-up names the area
  assert.equal(fu.learnBefore, false);
  // traceSkill applies the hinted reading: same score, hinted -> smaller rise than unhinted
  const plain = traceSkill(0.3, [{ score: 70, weight: 0.5, level: 'easy' }]).p;
  const hinted = traceSkill(0.3, [{ score: 70, weight: 0.5, level: 'easy', hinted: true }]).p;
  assert.ok(hinted < plain);
});

// ---------------- retry offer ----------------
test('retry offer: only main bank questions, skill < 50 % before, score < 60, text given, limits left', () => {
  const q = mainQ({ itemId: 'i1', selection: { pBefore: 0.3 } });
  const base = { question: q, answer: { status: 'answered', text: 'something' }, evaluation: { score: 40 }, questions: [q], maxQuestions: 10 };
  assert.equal(retryEligible(base), true);
  assert.equal(retryEligible({ ...base, evaluation: { score: 60 } }), false);
  assert.equal(retryEligible({ ...base, question: { ...q, selection: { pBefore: 0.5 } } }), false);
  assert.equal(retryEligible({ ...base, answer: { status: 'skipped', text: '' } }), false);
  assert.equal(retryEligible({ ...base, question: { ...q, kind: 'retry' } }), false);
  assert.equal(retryEligible({ ...base, questions: Array.from({ length: 10 }, () => q) }), false);
  assert.equal(retryEligible({ ...base, questions: Array.from({ length: 4 }, () => q) }), false); // 4 per skill
});

// ---------------- infrastructure ----------------
test('session lock: tasks for one session run one after another, even if one fails', async () => {
  const order = [];
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const a = withSessionLock('x', async () => {
    await sleep(30);
    order.push('a');
    throw new Error('boom');
  });
  const b = withSessionLock('x', async () => order.push('b'));
  const c = withSessionLock('y', async () => order.push('c')); // other session: not blocked
  await assert.rejects(a);
  await b;
  await c;
  assert.deepEqual(order, ['c', 'a', 'b']);
});

test('hard timeout: a request that IGNORES its abort signal is still given up on (then retried / reported busy)', async () => {
  const { callModel } = await import('../src/services/llm.js');
  const { MODEL_LIMITS } = await import('../src/config/models.js');
  MODEL_LIMITS['test-deaf-model'] = { rpm: 100, rpd: 100, concurrency: 1, timeoutMs: 50 };
  let attempts = 0;
  const deaf = () => {
    attempts++;
    return new Promise(() => {}); // never settles, whatever happens to the signal
  };
  const started = Date.now();
  await assert.rejects(callModel('test-deaf-model', deaf), (e) => e.kind === 'busy');
  assert.equal(attempts, 3);
  assert.ok(Date.now() - started < 15000); // 3 × (50 ms + 1 s hard stop) + 2 s + 6 s backoff
  delete MODEL_LIMITS['test-deaf-model'];
});

test('time-box: a hung call stops at the deadline (kind "deadline"), without waiting for retries', async () => {
  const { callModel } = await import('../src/services/llm.js');
  const { MODEL_LIMITS } = await import('../src/config/models.js');
  MODEL_LIMITS['test-deadline-model'] = { rpm: 100, rpd: 100, concurrency: 1, timeoutMs: 5000 };
  const hang = (model, signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const started = Date.now();
  await assert.rejects(callModel('test-deadline-model', hang, { deadline: Date.now() + 150 }), (e) => e.kind === 'deadline');
  assert.ok(Date.now() - started < 1000);
  delete MODEL_LIMITS['test-deadline-model'];
});
