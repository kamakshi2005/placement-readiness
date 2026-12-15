import test from 'node:test';
import assert from 'node:assert/strict';
import { plural, pct, masteryText, rangeHint, changeMessage } from '../src/lib/format.js';

test('plural', () => {
  assert.equal(plural(1, 'question'), '1 question');
  assert.equal(plural(0, 'question'), '0 questions');
  assert.equal(plural(3, 'question'), '3 questions');
  assert.equal(plural(2, 'summary', 'summaries'), '2 summaries');
});

test('mastery text always carries the range', () => {
  assert.equal(pct(0.724), '72%');
  assert.equal(masteryText(0.72, { low: 0.64, high: 0.8 }), '72% · likely 64–80%');
  assert.equal(masteryText(null), 'Not practised yet');
});

test('range hint: no answers, wide range, narrow range', () => {
  assert.match(rangeHint({ answers: 0 }), /no answers yet/);
  assert.match(rangeHint({ answers: 2, range: { low: 0.01, high: 0.87 } }), /still unsure/);
  assert.equal(rangeHint({ answers: 5, range: { low: 0.6, high: 0.75 } }), null);
});

test('gentle drop wording: encouraging, shows the way back, never alarming', () => {
  const m = changeMessage('Time and work', 0.6, 0.41);
  assert.match(m, /a couple of right answers will bring it back up/);
  assert.doesNotMatch(m, /fail|bad|poor|wrong|drop/i);
  assert.match(changeMessage('SQL', 0.3, 0.5), /progress/);
  assert.equal(changeMessage('SQL', 0.3, 0.3), null);
});
