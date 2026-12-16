// Simple & Compound Interest: easy simple interest · medium compound interest for 2 years · hard principal from CI − SI
import { rngFor, buildOptions, question, fmt } from './_shared.js';

export default [
  {
    id: 'si-basic', topic: 'simple-compound-interest', level: 'easy', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const P = 500 * rng.int(2, 40);
      const R = rng.int(3, 12);
      const T = rng.int(2, 6);
      const si = (P * R * T) / 100;
      const built = buildOptions(rng, si, [
        { value: P + si, reason: 'That is the AMOUNT (principal + interest); the question asks for the interest.' },
        { value: (P * R) / 100, reason: `That is the interest for one year; multiply by ${T} years.` },
        { value: P * ((1 + R / 100) ** T - 1), reason: 'That is compound interest; simple interest is the same every year.' },
      ], { unit: '₹', step: P / 100 });
      return question({ stem: `What is the simple interest on ₹${fmt(P)} at ${R} % a year for ${T} years?`,
        params: { P, R, T }, answer: si, unit: '₹', built,
        steps: [`Simple interest = principal × rate × time ÷ 100.`, `= ${fmt(P)} × ${R} × ${T} ÷ 100.`, `= ${fmt(si)}.`, `Answer: ₹${fmt(si)}.`] });
    },
  },
  {
    id: 'ci-two-years', topic: 'simple-compound-interest', level: 'medium', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const R = rng.pick([5, 10, 20, 15]);
      const P = 1000 * rng.int(1, 20);
      const y1 = (P * R) / 100;
      const A1 = P + y1;
      const y2 = (A1 * R) / 100;
      const ci = y1 + y2;
      const built = buildOptions(rng, ci, [
        { value: (2 * P * R) / 100, reason: 'That is simple interest; compound interest also earns interest on the first year\'s interest.' },
        { value: P + ci, reason: 'That is the AMOUNT; the question asks for the interest.' },
        { value: y2, reason: 'That is only the second year\'s interest.' },
      ], { unit: '₹', step: P / 100 });
      return question({ stem: `What is the compound interest on ₹${fmt(P)} at ${R} % a year for 2 years, compounded yearly?`,
        params: { P, R }, answer: ci, unit: '₹', built,
        steps: [`Year 1: ${R} % of ${fmt(P)} = ₹${fmt(y1)}, so the amount is ₹${fmt(A1)}.`, `Year 2: ${R} % of ${fmt(A1)} = ₹${fmt(y2)}.`, `Compound interest = ${fmt(y1)} + ${fmt(y2)} = ${fmt(ci)}.`, `Answer: ₹${fmt(ci)}.`] });
    },
  },
  {
    id: 'ci-si-diff', topic: 'simple-compound-interest', level: 'hard', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const R = rng.pick([4, 5, 8, 10, 20]);
      const P = 500 * rng.int(2, 40);
      const D = (P * R * R) / 10000;
      const built = buildOptions(rng, P, [
        { value: (D * 100) / R, reason: `The difference is P × (R/100)², so divide by (${R}/100)², not once by ${R}/100.` },
        { value: (D * 10000) / (2 * R * R), reason: 'There is no factor 2 in the 2-year difference: CI − SI = P × (R/100)².' },
        { value: (D * 10000) / R, reason: 'R must be squared: CI − SI = P × R² ÷ 10000.' },
      ], { unit: '₹', step: 500 });
      return question({ stem: `For 2 years at ${R} % a year, the compound interest on a sum is ₹${fmt(D)} more than the simple interest. What is the sum?`,
        params: { R, D }, answer: P, unit: '₹', built,
        steps: ['For 2 years, CI − SI = P × (R/100)² (the interest earned on the first year\'s interest).', `${fmt(D)} = P × (${R}/100)² = P × ${String((R * R) / 10000)}.`, `P = ${fmt(D)} ÷ ${String((R * R) / 10000)} = ${fmt(P)}.`, `Answer: ₹${fmt(P)}.`] });
    },
  },
];
