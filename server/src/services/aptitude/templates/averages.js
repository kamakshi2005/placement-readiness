// Averages: easy average of a list · medium value that moved the average · hard the overlapping middle result
import { rngFor, buildOptions, question, fmt } from './_shared.js';

export default [
  {
    id: 'avg-list', topic: 'averages', level: 'easy', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const n = rng.int(4, 6);
      const avg = rng.int(20, 90);
      let xs;
      do {
        xs = Array.from({ length: n - 1 }, () => avg + rng.int(-15, 15));
        xs.push(n * avg - xs.reduce((s, x) => s + x, 0)); // the last value balances the list: the average is exactly avg
      } while (Math.abs(xs.at(-1) - avg) > 20);
      const total = xs.reduce((s, x) => s + x, 0);
      const ans = total / n;
      const built = buildOptions(rng, ans, [
        { value: total / (n - 1), reason: `There are ${n} values: divide by ${n}.` },
        { value: total / (n + 1), reason: `There are ${n} values: divide by ${n}.` },
        { value: [...xs].sort((p, q) => p - q)[Math.floor(n / 2)], reason: 'That is the middle value (median), not the average.' },
      ], { step: 1 });
      return question({ stem: `The marks of ${n} students are ${xs.join(', ')}. What is their average?`,
        params: { xs }, answer: ans, unit: '', built,
        steps: [`Sum = ${xs.join(' + ')} = ${total}.`, `Number of values = ${n}.`, `Average = ${total} ÷ ${n} = ${fmt(ans)}.`, `Answer: ${fmt(ans)}.`] });
    },
  },
  {
    id: 'avg-added', topic: 'averages', level: 'medium', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const n = rng.int(4, 12);
      const A = rng.int(15, 60);
      const up = rng.int(1, 4);
      const B = A + up;
      const ans = (n + 1) * B - n * A;
      const built = buildOptions(rng, ans, [
        { value: B, reason: 'The new value must reach the new average AND lift every old value: it is more than the new average.' },
        { value: A + n * up, reason: `Each of the ${n} old values and the new one share the rise: (n + 1) × new average − n × old average.` },
        { value: (n + 1) * B, reason: 'That is the new total, not the added value.' },
      ], { step: up });
      return question({ stem: `The average of ${n} numbers is ${A}. When one more number is added, the average becomes ${B}. What is the number that was added?`,
        params: { n, A, B }, answer: ans, unit: '', built,
        steps: [`Old total = ${n} × ${A} = ${n * A}.`, `New total = ${n + 1} × ${B} = ${(n + 1) * B}.`, `Added number = ${(n + 1) * B} − ${n * A} = ${fmt(ans)}.`, `Answer: ${fmt(ans)}.`] });
    },
  },
  {
    id: 'avg-middle', topic: 'averages', level: 'hard', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let m, A, x, y, ans;
      do {
        m = rng.int(4, 7); // 2m − 1 results; the first m and the last m share the m-th
        A = rng.int(30, 70);
        x = A + rng.int(-6, 6);
        y = A + rng.int(-6, 6);
        ans = m * x + m * y - (2 * m - 1) * A;
      } while (x === y || Math.abs(ans - A) > 20); // keep the middle result believable (near the average)
      const n = 2 * m - 1;
      const built = buildOptions(rng, ans, [
        { value: (x + y) / 2, reason: 'Averaging the two averages does not find one value.' },
        { value: m * x + m * y - 2 * m * A, reason: `There are ${n} results, not ${2 * m}: the total is ${n} × ${A}.` },
        { value: m * x + m * y - n * x, reason: `The total of all ${n} results uses the overall average ${A}.` },
      ], { step: 1 });
      return question({ stem: `The average of ${n} results is ${A}. The average of the first ${m} is ${x} and the average of the last ${m} is ${y}. What is the ${m}th result?`,
        params: { m, A, x, y }, answer: ans, unit: '', built,
        steps: [`The first ${m} and the last ${m} together count the ${m}th result twice.`, `First ${m}: ${m} × ${x} = ${m * x}. Last ${m}: ${m} × ${y} = ${m * y}. All ${n}: ${n} × ${A} = ${n * A}.`, `${m}th result = ${m * x} + ${m * y} − ${n * A} = ${fmt(ans)}.`, `Answer: ${fmt(ans)}.`] });
    },
  },
];
