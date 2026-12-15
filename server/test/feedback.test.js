// Phase 7 B1: feedback built from the aggregated key-point labels never contradicts them
import test from 'node:test';
import assert from 'node:assert/strict';
import { consistentFeedback, mentions } from '../src/services/scoring/feedback.js';

const kps = [
  { text: 'Thread pools reuse threads, which saves memory and creation time', label: 'covered' },
  { text: 'The queue holds tasks until a worker thread is free', label: 'partial' },
  { text: 'Pool size should match the number of CPU cores for CPU-bound work', label: 'missing' },
];

test('an AI "improve" line about a COVERED point is dropped (the live-test case)', () => {
  const fb = consistentFeedback({
    keyPoints: kps,
    ai: { strengths: ['Clear structure'], improvements: ['Mention the memory savings from reusing threads', 'Use a concrete example from a web server'] },
  });
  assert.ok(!fb.improvements.some((l) => /memory/i.test(l)), fb.improvements.join(' | '));
  assert.equal(fb.improvements[0], `Add: ${kps[2].text}`); // missed point first
  assert.equal(fb.improvements[1], `Explain more fully: ${kps[1].text}`);
  assert.ok(fb.improvements.includes('Use a concrete example from a web server')); // one harmless AI line kept
});

test('strengths never praise a missed point; fallback names covered points', () => {
  const fb = consistentFeedback({ keyPoints: kps, ai: { strengths: ['Explains that pool size should match the CPU cores'], improvements: [] } });
  assert.deepEqual(fb.strengths, [`Covered: ${kps[0].text}`]);
});

test('accepted errors become "check this" items; all covered + no errors -> only an AI extra (if any)', () => {
  const fb = consistentFeedback({ keyPoints: kps, errors: [{ text: 'threads never block', explanation: 'Threads can block on I/O.' }] });
  assert.ok(fb.improvements.includes('Check this: Threads can block on I/O.'));
  const all = consistentFeedback({ keyPoints: kps.map((k) => ({ ...k, label: 'covered' })), ai: { improvements: ['Add an example'] } });
  assert.deepEqual(all.improvements, ['Add an example']);
});

test('mentions: needs at least half of the key point words', () => {
  assert.ok(mentions('talk about memory savings when reusing threads', kps[0].text));
  assert.ok(!mentions('add an example', kps[0].text));
});
