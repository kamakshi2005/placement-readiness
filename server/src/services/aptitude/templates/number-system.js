// Number System: easy HCF · medium LCM (bells) · hard smallest number leaving the same remainder
import { rngFor, buildOptions, question, fmt, gcd, lcm } from './_shared.js';

export default [
  {
    id: 'ns-hcf', topic: 'number-system', level: 'easy', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let h, p, q;
      do {
        h = rng.int(4, 25);
        p = rng.int(2, 9);
        q = rng.int(2, 9);
      } while (p === q || gcd(p, q) !== 1);
      const [x, y] = [h * Math.min(p, q), h * Math.max(p, q)];
      const built = buildOptions(rng, h, [
        { value: lcm(x, y), reason: 'That is the LCM (the smallest number both divide INTO), not the HCF.' },
        { value: y - x, reason: 'The difference of the two numbers is not always their HCF.' },
        { value: h % 2 === 0 ? h / 2 : h * 2, reason: `${h % 2 === 0 ? 'It divides both, but it is not the HIGHEST common factor.' : 'It does not divide both numbers.'}` },
      ], { step: 1, min: 1 });
      return question({ stem: `What is the HCF (highest common factor) of ${x} and ${y}?`,
        params: { x, y }, answer: h, unit: '', built,
        steps: [`${x} = ${h} × ${x / h} and ${y} = ${h} × ${y / h}.`, `${x / h} and ${y / h} have no common factor except 1.`, `So the highest number dividing both is ${h}.`, `Answer: ${h}.`] });
    },
  },
  {
    id: 'ns-bells', topic: 'number-system', level: 'medium', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let xs, L;
      do {
        xs = [rng.int(2, 10), rng.int(4, 15), rng.int(6, 20)].sort((p, q) => p - q);
        L = xs.reduce(lcm);
      } while (new Set(xs).size < 3 || L > 360 || L === xs[0] * xs[1] * xs[2]);
      const built = buildOptions(rng, L, [
        { value: xs[0] * xs[1] * xs[2], reason: 'Multiplying gives A common multiple, but not the LEAST one.' },
        { value: xs[0] + xs[1] + xs[2], reason: 'Adding the intervals does not make them line up.' },
        { value: xs.reduce(gcd), reason: 'That is the HCF; the bells line up at the LCM.' },
      ], { unit: 'minutes', step: xs[0], min: 1 });
      return question({ stem: `Three bells ring every ${xs[0]}, ${xs[1]} and ${xs[2]} minutes. They ring together now. After how many minutes will they next ring together?`,
        params: { xs }, answer: L, unit: 'minutes', built,
        steps: ['We need the smallest number that all three divide into: the LCM.', `LCM(${xs[0]}, ${xs[1]}) = ${lcm(xs[0], xs[1])}.`, `LCM(${lcm(xs[0], xs[1])}, ${xs[2]}) = ${L}.`, `Answer: ${L} minutes.`] });
    },
  },
  {
    id: 'ns-remainder', topic: 'number-system', level: 'hard', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let xs, L, r;
      do {
        xs = [rng.int(3, 9), rng.int(5, 12), rng.int(6, 16)].sort((p, q) => p - q);
        L = xs.reduce(lcm);
        r = rng.int(1, xs[0] - 1);
      } while (new Set(xs).size < 3 || L > 400);
      const ans = L + r;
      const built = buildOptions(rng, ans, [
        { value: L, reason: `${L} leaves remainder 0; add the remainder ${r}.` },
        { value: L - r, reason: `Subtracting gives remainder ${xs[0] - r} by ${xs[0]}, not ${r}: add the remainder.` },
        { value: xs[0] * xs[1] * xs[2] + r, reason: 'It works, but it is not the SMALLEST: use the LCM, not the product.' },
      ], { step: 1 });
      return question({ stem: `Apart from ${r} itself, what is the smallest number that leaves a remainder of ${r} when divided by ${xs[0]}, ${xs[1]} or ${xs[2]}?`,
        params: { xs, r }, answer: ans, unit: '', built,
        steps: [`A number divisible by all three is a multiple of their LCM.`, `LCM(${xs.join(', ')}) = ${L}.`, `Add the remainder: ${L} + ${r} = ${ans}.`, `Answer: ${ans}.`] });
    },
  },
];
