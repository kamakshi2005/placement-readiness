import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeQuality } from '../src/services/adaptive/itemBank.js';

const item = (text, level = 'medium', nKp = 3) => ({
  text,
  level,
  reference: { answer: 'ref', keyPoints: Array.from({ length: nKp }, (_, i) => ({ id: `k${i + 1}`, text: `p${i}` })) },
});
const ok = { singleQuestion: true, level: 'medium', referenceCorrect: true, note: '' };

test('a clean item passes', () => {
  const q = judgeQuality(item('How does the Node.js event loop handle I/O?'), ok);
  assert.equal(q.passed, true);
  assert.equal(q.notes, '');
});

test('two-part questions fail on the code check even if the checker says single', () => {
  const q = judgeQuality(item('What is Docker, and how does it differ from a VM?'), ok);
  assert.equal(q.passed, false);
  assert.match(q.notes, /code check/);
});

test('a level the checker reads differently is discarded, not relabelled', () => {
  const q = judgeQuality(item('What is Docker?', 'hard'), { ...ok, level: 'easy' });
  assert.equal(q.passed, false);
  assert.equal(q.levelMatches, false);
  assert.equal(q.checkerLevel, 'easy');
  assert.match(q.notes, /reads it as easy, not hard/);
});

test('a wrong reference answer, a missing verdict, or < 3 key points all fail', () => {
  assert.equal(judgeQuality(item('How does X work?'), { ...ok, referenceCorrect: false, note: 'wrong claim' }).passed, false);
  assert.equal(judgeQuality(item('How does X work?'), undefined).passed, false);
  assert.equal(judgeQuality(item('How does X work?', 'medium', 2), ok).passed, false);
});
