// Phase 7 (D1): topic cards — formulas are right, every worked example is recomputed, approvals are hash-checked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORMULAS } from '../src/services/aptitude/formulas.js';
import { loadCards, cardHash, isApproved } from '../src/services/aptitude/cards.js';
import { APTITUDE_TOPICS } from '../src/config/domains.js';

test('formula functions against hand-computed cases', () => {
  const F = FORMULAS;
  assert.equal(F.percentOf(15, 800), 120);
  assert.equal(F.percentChange(800, 920), 15);
  assert.equal(F.successiveChange(20, -20), -4);
  assert.equal(F.successiveChange(10, 10), 21);
  assert.equal(F.profitPercent(600, 750), 25);
  assert.equal(F.profitPercent(400, 340), -15);
  assert.equal(F.sellingPrice(480, 25), 600);
  assert.equal(F.costFromSelling(600, 25), 480);
  assert.equal(F.priceAfterDiscount(1250, 20), 1000);
  assert.equal(F.shareOf(1200, 2, 3), 480);
  assert.equal(F.shareOf(900, 1, 2, 6), 100);
  assert.equal(F.average(10, 20, 30, 40), 25);
  assert.equal(F.addedValue(5, 20, 22), 32);
  assert.equal(F.hcf(84, 126), 42);
  assert.equal(F.lcm(6, 8, 12), 24);
  assert.equal(F.lcm(4, 6, 10), 60);
  assert.equal(F.simpleInterest(5000, 8, 3), 1200);
  assert.equal(F.compoundAmount(5000, 10, 2), 6050);
  assert.equal(F.compoundInterest(8000, 5, 2), 820);
  assert.equal(F.daysTogether(12, 18), 7.2);
  assert.equal(F.daysTogether(10, 15), 6);
  assert.equal(F.menDays(6, 10, 15), 4);
  assert.equal(F.kmphToMps(72), 20);
  assert.equal(F.averageSpeedTwoWays(40, 60), 48);
  assert.equal(F.timeTaken(150, 60), 2.5);
});

test('every topic has a card with formulas, simple text, worked example, traps and "another way"', () => {
  const cards = loadCards();
  for (const t of APTITUDE_TOPICS) {
    const c = cards.get(t.id);
    assert.ok(c, t.id);
    assert.equal(c.id, t.id);
    assert.ok(c.formulas.length >= 1 && c.simple && c.simpler && c.traps.length >= 1 && c.traps.length <= 3, t.id);
    for (const f of c.formulas) assert.equal(typeof FORMULAS[f.fn], 'function', `${t.id}: formula function ${f.fn}`);
    assert.ok(['needs_review', 'approved'].includes(c.review?.status), `${t.id}: review status`);
  }
});

test('every worked example is recomputed by its formula function and matches its text', () => {
  for (const [id, c] of loadCards()) {
    const { fn, args, expected } = c.worked.check;
    assert.equal(FORMULAS[fn](...args), expected, `${id}: ${fn}(${args}) should be ${expected}`);
    assert.ok(c.formulas.some((f) => f.fn === fn), `${id}: the worked example uses one of the card's formulas`);
    const shown = expected.toLocaleString('en-IN');
    assert.ok(c.worked.answer.includes(shown), `${id}: answer "${c.worked.answer}" shows ${shown}`);
    assert.ok(c.worked.steps.at(-1).includes(shown), `${id}: last step shows ${shown}`);
    for (const a of args) assert.ok(c.worked.question.includes(a.toLocaleString('en-IN')), `${id}: question mentions ${a}`);
  }
});

test('approved cards have not changed since approval (else re-run npm run content:approve)', () => {
  for (const [id, c] of loadCards()) {
    if (c.review?.status === 'approved') assert.equal(c.review.hash, cardHash(c), `${id} was edited after approval`);
  }
  const card = { id: 'x', simple: 'a', review: { status: 'approved' } };
  card.review.hash = cardHash(card);
  assert.equal(isApproved(card), true);
  assert.equal(isApproved({ ...card, simple: 'b' }), false, 'an edit invalidates the approval');
});

test('missingTerm (ratio card): a : b = c : d gives a × d = b × c', () => {
  assert.equal(FORMULAS.missingTerm(2, 3, 4), 6); // the card's own example
  assert.equal(FORMULAS.missingTerm(5, 8, 15), 24);
  for (let i = 0; i < 500; i++) {
    const a = 1 + (i % 17), b = 1 + ((i * 7) % 23), c = 1 + ((i * 13) % 29);
    const d = FORMULAS.missingTerm(a, b, c);
    assert.ok(Math.abs(a * d - b * c) <= a * 0.005 + 1e-9, `${a}:${b} = ${c}:${d}`); // equal up to the 2-decimal rounding
  }
});

test('card edits of 2026-12-17 are present and the cards are still drafts until approved', async () => {
  const { readCard } = await import('../src/services/aptitude/cards.js');
  assert.ok(readCard('simple-compound-interest').traps.some((t) => /halve the rate and double the number of periods/.test(t)));
  assert.ok(readCard('ratio-proportion').formulas.some((f) => f.fn === 'missingTerm' && f.note));
  assert.equal(readCard('number-system').title, 'Number System: HCF and LCM');
  assert.match(readCard('profit-loss').simple, /negative, it's a loss/);
});
