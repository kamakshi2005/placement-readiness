// Phase 7 B2: key-point back-fill merge rules (pure parts; the AI calls are not tested here)
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeKeyPoints, nextIds, missingKeyPoints } from '../src/services/adaptive/keyPointBackfill.js';
import { judgeQuality } from '../src/services/adaptive/itemBank.js';

const item = (level, n) => ({ level, reference: { answer: 'ref', keyPoints: Array.from({ length: n }, (_, i) => ({ id: `k${i + 1}`, text: `point ${i + 1}` })) } });

test('minimum per level: easy 3, medium/hard 4', () => {
  assert.equal(missingKeyPoints(item('easy', 3)), 0);
  assert.equal(missingKeyPoints(item('medium', 3)), 1);
  assert.equal(missingKeyPoints(item('hard', 2)), 2);
  assert.deepEqual(nextIds(item('hard', 3).reference.keyPoints, 2), ['k4', 'k5']);
});

test('only correct + supported + distinct proposals are kept, never more than needed; leaking hints rewritten or dropped', () => {
  const it = item('hard', 3);
  const proposals = [
    { id: 'k4', text: 'wrong idea', hint: 'h' },
    { id: 'k5', text: 'how the cache is invalidated on writes', hint: 'Think about what happens to stale data after an update.' },
    { id: 'k6', text: 'spare point', hint: 'Consider the spare.' },
  ];
  const verdicts = [
    { id: 'k4', correct: false, supported: true, distinct: true, why: 'false' },
    { id: 'k5', correct: true, supported: true, distinct: true, why: '' },
    { id: 'k6', correct: true, supported: true, distinct: true, why: '' },
  ];
  const r = mergeKeyPoints(it, proposals, verdicts, [{ id: 'k5', leaks: false, rewrite: '' }]);
  assert.deepEqual(r.added, ['k5']); // one was missing, the spare is not added
  assert.equal(r.keyPoints.length, 4);
  assert.equal(r.keyPoints[3].hint, proposals[1].hint);
  assert.equal(r.rejected[0].why, 'not correct: false');
  const leak = mergeKeyPoints(it, [proposals[1]], [verdicts[1]], [{ id: 'k5', leaks: true, rewrite: '' }]);
  assert.equal(leak.keyPoints[3].hint, undefined); // dropped, key point kept
});

test('quality check c3: a medium/hard item needs 4 key points', () => {
  const v = { singleQuestion: true, level: 'medium', referenceCorrect: true };
  assert.equal(judgeQuality({ ...item('medium', 3), text: 'How does X work?' }, v).passed, false);
  assert.match(judgeQuality({ ...item('medium', 3), text: 'How does X work?' }, v).notes, /fewer than 4 key points/);
  assert.equal(judgeQuality({ ...item('medium', 4), text: 'How does X work?' }, v).passed, true);
  assert.equal(judgeQuality({ ...item('easy', 3), text: 'What is X?' }, { ...v, level: 'easy' }).passed, true);
});
