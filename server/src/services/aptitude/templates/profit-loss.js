// Profit & Loss: easy profit % · medium cost price from selling price · hard marked price with discount + profit
import { rngFor, buildOptions, question, fmt } from './_shared.js';

export default [
  {
    id: 'pl-percent', topic: 'profit-loss', level: 'easy', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const pct = rng.pick([5, 10, 12.5, 15, 20, 25, 30, 40, 50]);
      const loss = rng.next() < 0.3;
      const cp = 40 * rng.int(3, 50);
      const sp = cp * (1 + (loss ? -pct : pct) / 100);
      const d = Math.abs(sp - cp);
      const built = buildOptions(rng, pct, [
        { value: (d / sp) * 100, reason: `The ${loss ? 'loss' : 'profit'} was divided by the selling price; profit and loss % are always on the cost price.` },
        { value: d, reason: `₹${fmt(d)} is the ${loss ? 'loss' : 'profit'} in rupees, not a percentage.` },
        { value: pct + 10, reason: 'Check the division: difference ÷ cost price × 100.' },
      ], { unit: '%', step: 5 });
      return question({ stem: `A shopkeeper buys an item for ₹${fmt(cp)} and sells it for ₹${fmt(sp)}. What is the ${loss ? 'loss' : 'profit'} percentage?`,
        params: { cp, sp }, answer: pct, unit: '%', built,
        steps: [`${loss ? 'Loss' : 'Profit'} = ${fmt(Math.max(cp, sp))} − ${fmt(Math.min(cp, sp))} = ₹${fmt(d)}.`, `${loss ? 'Loss' : 'Profit'} % = ${fmt(d)} ÷ ${fmt(cp)} × 100 (always on the cost price).`, `= ${fmt(pct)}.`, `Answer: ${fmt(pct, '%')} ${loss ? 'loss' : 'profit'}.`] });
    },
  },
  {
    id: 'pl-cost', topic: 'profit-loss', level: 'medium', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const pct = rng.pick([10, 20, 25, 50]);
      const cp = 20 * rng.int(5, 100);
      const sp = cp * (1 + pct / 100);
      const built = buildOptions(rng, cp, [
        { value: sp * (1 - pct / 100), reason: `Taking ${pct} % OFF the selling price is a common mistake: the ${pct} % was added to the cost price, so divide by ${1 + pct / 100}.` },
        { value: sp - pct, reason: `${pct} is a percentage, not rupees.` },
        { value: sp * (1 + pct / 100), reason: 'That adds the profit again instead of removing it.' },
      ], { unit: '₹', step: 20 });
      return question({ stem: `An item is sold for ₹${fmt(sp)} at a profit of ${pct} %. What was its cost price?`,
        params: { sp, pct }, answer: cp, unit: '₹', built,
        steps: [`Selling price = cost price × (1 + ${pct}/100) = cost price × ${1 + pct / 100}.`, `So cost price = ${fmt(sp)} ÷ ${1 + pct / 100}.`, `= ${fmt(cp)}.`, `Answer: ₹${fmt(cp)}.`] });
    },
  },
  {
    id: 'pl-marked', topic: 'profit-loss', level: 'hard', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const d = rng.pick([10, 20, 25, 40]);
      const p = rng.pick([8, 10, 20, 25, 50]);
      const m = rng.int(2, 20);
      const cp = (100 - d) * m;
      const mp = m * (100 + p);
      const built = buildOptions(rng, mp, [
        { value: cp * (1 + (p + d) / 100), reason: `Adding the profit % and the discount % does not work: they are on different prices.` },
        { value: cp * (1 + p / 100), reason: 'That is the selling price; the marked price must be higher so that the discount still leaves this.' },
        { value: cp * (1 + p / 100) * (1 + d / 100), reason: `Adding ${d} % to the selling price is not the same as a price that is ${d} % off: divide by (1 − ${d}/100).` },
      ], { unit: '₹', step: 10 });
      return question({ stem: `An item costs a shopkeeper ₹${fmt(cp)}. They want a ${p} % profit even after giving a ${d} % discount on the marked price. What should the marked price be?`,
        params: { cp, d, p }, answer: mp, unit: '₹', built,
        steps: [`Selling price needed = ${fmt(cp)} × (1 + ${p}/100) = ₹${fmt(cp * (1 + p / 100))}.`, `After a ${d} % discount the customer pays ${100 - d} % of the marked price.`, `Marked price = ${fmt(cp * (1 + p / 100))} ÷ ${fmt((100 - d) / 100)} = ${fmt(mp)}.`, `Answer: ₹${fmt(mp)}.`] });
    },
  },
];
