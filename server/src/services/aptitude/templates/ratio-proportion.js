// Ratio & Proportion: easy share in a ratio · medium ratio after adding to both · hard mixture: water to add
import { rngFor, buildOptions, question, fmt, gcd } from './_shared.js';

const NAMES = [['Riya', 'Aman'], ['Kavya', 'Arjun'], ['Meera', 'Rahul'], ['Sana', 'Vikram'], ['Divya', 'Karan']];

export default [
  {
    id: 'ratio-share', topic: 'ratio-proportion', level: 'easy', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const [a, b] = rng.pick([[1, 2], [2, 3], [3, 4], [3, 5], [4, 5], [2, 5], [5, 7], [3, 7]]);
      const k = 10 * rng.int(2, 40);
      const total = (a + b) * k;
      const [x, y] = rng.pick(NAMES);
      const ans = a * k;
      const built = buildOptions(rng, ans, [
        { value: b * k, reason: `That is ${y}'s share; ${x} has the first number of the ratio.` },
        { value: total / a, reason: `Divide by the total number of parts (${a} + ${b} = ${a + b}), not by one side.` },
        { value: total / 2, reason: 'Half each would be a 1 : 1 ratio.' },
      ], { unit: '₹', step: k });
      return question({ stem: `${x} and ${y} share ₹${fmt(total)} in the ratio ${a} : ${b}. How much does ${x} get?`,
        params: { total, a, b }, answer: ans, unit: '₹', built,
        steps: [`Total parts = ${a} + ${b} = ${a + b}.`, `One part = ${fmt(total)} ÷ ${a + b} = ₹${fmt(k)}.`, `${x} has ${a} parts: ${a} × ${fmt(k)} = ${fmt(ans)}.`, `Answer: ₹${fmt(ans)}.`] });
    },
  },
  {
    id: 'ratio-add', topic: 'ratio-proportion', level: 'medium', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let a, b, k, n, c, d;
      do {
        [a, b] = rng.pick([[2, 3], [3, 4], [3, 5], [4, 7], [2, 5], [5, 8]]);
        k = rng.int(2, 12);
        n = rng.int(2, 20);
        const g = gcd(a * k + n, b * k + n);
        [c, d] = [(a * k + n) / g, (b * k + n) / g];
      } while (c === a && d === b);
      const ans = a * k;
      const built = buildOptions(rng, ans, [
        { value: b * k, reason: 'That is the larger number.' },
        { value: a * k + n, reason: `That is the smaller number AFTER ${n} was added.` },
        { value: k, reason: `${k} is the size of one ratio part, not the number.` },
      ], { step: a });
      return question({ stem: `Two numbers are in the ratio ${a} : ${b}. If ${n} is added to each, the ratio becomes ${c} : ${d}. What is the smaller number?`,
        params: { a, b, n, c, d }, answer: ans, unit: '', built,
        steps: [`Call the numbers ${a}x and ${b}x.`, `(${a}x + ${n}) : (${b}x + ${n}) = ${c} : ${d}, so ${d}(${a}x + ${n}) = ${c}(${b}x + ${n}).`, `${d * a}x + ${d * n} = ${c * b}x + ${c * n}, so x = ${Math.abs(d * n - c * n)} ÷ ${Math.abs(c * b - d * a)} = ${k}.`, `Smaller number = ${a} × ${k} = ${fmt(ans)}.`] });
    },
  },
  {
    id: 'ratio-mixture', topic: 'ratio-proportion', level: 'hard', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let a, b, c, d;
      do {
        [a, b] = rng.pick([[2, 1], [3, 1], [3, 2], [4, 1], [5, 3], [5, 2]]);
        [c, d] = rng.pick([[1, 1], [1, 2], [2, 3], [3, 4], [2, 1], [3, 2], [4, 3]]);
      } while (c / d >= a / b);
      const k = c * rng.int(3, 12); // milk = a·k must be divisible by c
      const milk = a * k;
      const water = b * k;
      const newWater = (milk * d) / c;
      const ans = newWater - water;
      const built = buildOptions(rng, ans, [
        { value: newWater, reason: `That is the total water needed; ${fmt(water)} litres are already there.` },
        { value: ((a + b) * k * d) / c - water, reason: 'The target ratio compares milk with water: use the milk (which does not change), not the whole mixture.' },
        { value: ((a + b) * k * d) / (c + d), reason: 'That is the water share of the old mixture at the new ratio, not the water to add.' },
      ], { unit: 'litres', step: Math.max(1, k / c) });
      return question({ stem: `A ${fmt((a + b) * k)}-litre mixture has milk and water in the ratio ${a} : ${b}. How much water must be added to make the ratio ${c} : ${d}?`,
        params: { a, b, c, d, total: (a + b) * k }, answer: ans, unit: 'litres', built,
        steps: [`Milk = ${fmt((a + b) * k)} × ${a}/${a + b} = ${fmt(milk)} litres; water = ${fmt(water)} litres.`, `The milk stays the same. At ${c} : ${d}, water = ${fmt(milk)} × ${d}/${c} = ${fmt(newWater)} litres.`, `Water to add = ${fmt(newWater)} − ${fmt(water)} = ${fmt(ans)}.`, `Answer: ${fmt(ans, 'litres')}.`] });
    },
  },
];
