// Percentages: easy p % of x · medium percentage change · hard two successive changes
import { rngFor, buildOptions, question, fmt, gcd } from './_shared.js';

export default [
  {
    id: 'pct-of', topic: 'percentages', level: 'easy', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const p = rng.pick([5, 8, 12, 15, 20, 25, 30, 35, 40, 45, 60, 75]);
      const unitX = 100 / gcd(p, 100); // x must be a multiple of this for a whole-number answer
      const x = unitX * rng.int(Math.ceil(40 / unitX), Math.floor(2000 / unitX));
      const ans = (p * x) / 100;
      const built = buildOptions(rng, ans, [
        { value: (p * x) / 10, reason: 'The decimal point slipped: p % means dividing by 100, not 10.' },
        { value: x - ans, reason: `That is what is LEFT after taking ${p} %, not ${p} % itself.` },
        { value: x / p, reason: `That divides by ${p} instead of multiplying by ${p}/100.` },
      ], { step: unitX > 4 ? p / 5 : 5 });
      return question({ stem: `What is ${p} % of ${fmt(x)}?`, params: { p, x }, answer: ans, unit: '', built,
        steps: [`${p} % means ${p} out of every 100.`, `1 % of ${fmt(x)} = ${fmt(x)} ÷ 100 = ${fmt(x / 100)}.`, `${p} % = ${p} × ${fmt(x / 100)} = ${fmt(ans)}.`, `Answer: ${fmt(ans)}.`] });
    },
  },
  {
    id: 'pct-change', topic: 'percentages', level: 'medium', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const pct = rng.pick([5, 10, 15, 20, 25, 30, 40, 50]);
      const up = rng.next() < 0.6;
      const old = 20 * rng.int(3, 60);
      const nw = old * (1 + (up ? pct : -pct) / 100);
      const diff = Math.abs(nw - old);
      const item = rng.pick(['a bus ticket', 'a phone plan', 'a book', 'a monthly rent', 'a bag of rice']);
      const built = buildOptions(rng, pct, [
        { value: (diff / nw) * 100, reason: `The change was divided by the NEW price (₹${fmt(nw)}); a percentage change is always on the old price.` },
        { value: diff, reason: `₹${fmt(diff)} is the change in rupees, not a percentage of the old price.` },
        { value: pct * 2, reason: 'Check the division: change ÷ old price × 100.' },
      ], { unit: '%', step: 5 });
      return question({ stem: `The price of ${item} ${up ? 'rises' : 'falls'} from ₹${fmt(old)} to ₹${fmt(nw)}. What is the percentage ${up ? 'increase' : 'decrease'}?`,
        params: { old, nw, up }, answer: pct, unit: '%', built,
        steps: [`Change = ${fmt(Math.max(old, nw))} − ${fmt(Math.min(old, nw))} = ₹${fmt(diff)}.`, `Percentage change = change ÷ OLD price × 100 = ${fmt(diff)} ÷ ${fmt(old)} × 100.`, `= ${fmt(pct)}.`, `Answer: ${fmt(pct, '%')} ${up ? 'increase' : 'decrease'}.`] });
    },
  },
  {
    id: 'pct-successive', topic: 'percentages', level: 'hard', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const a = rng.pick([10, 20, 30, 40, 50]);
      const b = rng.pick([10, 20, 30, 40, 50]);
      const firstUp = rng.next() < 0.5;
      const x = firstUp ? a : -a;
      const y = firstUp ? -b : b;
      const net = x + y + (x * y) / 100;
      const built = buildOptions(rng, net, [
        { value: x + y, reason: 'Adding the two percentages ignores that the second change works on the NEW price.' },
        { value: x + y - (x * y) / 100, reason: 'The product term has the wrong sign: net = a + b + (a × b) ÷ 100 with a decrease written as negative.' },
        { value: -net, reason: 'Right size, wrong direction: check whether the final price is above or below the start.' },
      ], { unit: 'change%', step: 2, allowNegative: true, allowZero: true });
      const word = (v) => (v > 0 ? `increased by ${v} %` : `decreased by ${-v} %`);
      return question({ stem: `A price is first ${word(x)} and then ${word(y)}. What is the overall change?`,
        params: { x, y }, answer: net, unit: 'change%', built,
        steps: ['Start with ₹100 to make it easy.', `After the first change: 100 → ${fmt(100 + x)}.`, `After the second change: ${fmt(100 + x)} × ${fmt(1 + y / 100)} = ${fmt(100 + net)}.`, `From 100 to ${fmt(100 + net)}: answer ${fmt(net, 'change%')}.`] });
    },
  },
];
