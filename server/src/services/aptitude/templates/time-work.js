// Time & Work: easy men × days · medium two people together · hard one person's time from the pair's time
import { rngFor, buildOptions, question, fmt, isClean } from './_shared.js';

export default [
  {
    id: 'tw-men-days', topic: 'time-work', level: 'easy', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let m1, d1, m2;
      do {
        m1 = rng.int(3, 20);
        d1 = rng.int(4, 30);
        m2 = rng.int(2, 30);
      } while (m1 === m2 || !isClean((m1 * d1) / m2) || (m1 * d1) / m2 < 1);
      const ans = (m1 * d1) / m2;
      const built = buildOptions(rng, ans, [
        { value: (d1 * m2) / m1, reason: `More workers should take FEWER days: men × days stays the same, so divide by ${m2}.` },
        { value: d1 - (m2 - m1), reason: 'Days do not go down one for one with extra workers; men × days stays the same.' },
        { value: m1 * d1, reason: `${m1 * d1} is the total "man-days" of work; divide by ${m2} workers.` },
      ], { unit: 'days', step: 1 });
      return question({ stem: `${m1} workers can finish a job in ${d1} days. How many days will ${m2} workers take to finish the same job, working at the same rate?`,
        params: { m1, d1, m2 }, answer: ans, unit: 'days', built,
        steps: [`Total work = ${m1} × ${d1} = ${m1 * d1} worker-days.`, `With ${m2} workers: ${m1 * d1} ÷ ${m2}.`, `= ${fmt(ans)}.`, `Answer: ${fmt(ans, 'days')}.`] });
    },
  },
  {
    id: 'tw-together', topic: 'time-work', level: 'medium', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let a, b;
      do {
        a = rng.int(4, 30);
        b = rng.int(4, 40);
      } while (a === b || !isClean((a * b) / (a + b)));
      const ans = (a * b) / (a + b);
      const built = buildOptions(rng, ans, [
        { value: (a + b) / 2, reason: 'Averaging the days is a common trap: together they must be faster than either one alone.' },
        { value: a + b, reason: 'Adding the days makes it slower; add the work done per day instead.' },
        { value: Math.abs(a - b), reason: 'The difference of the days has no meaning here; add the daily parts 1/a + 1/b.' },
      ], { unit: 'days', step: 1 });
      return question({ stem: `A can finish a job in ${a} days and B can finish it in ${b} days. Working together, how many days will they take?`,
        params: { a, b }, answer: ans, unit: 'days', built,
        steps: [`In one day A does 1/${a} of the job and B does 1/${b}.`, `Together in one day: 1/${a} + 1/${b} = ${a + b}/${a * b} of the job.`, `Whole job: ${a * b} ÷ ${a + b} = ${fmt(ans)}.`, `Answer: ${fmt(ans, 'days')}.`] });
    },
  },
  {
    id: 'tw-one-alone', topic: 'time-work', level: 'hard', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let a, b, t;
      do {
        a = rng.int(4, 30);
        b = rng.int(4, 40);
        t = (a * b) / (a + b);
      } while (a === b || !isClean(t));
      const built = buildOptions(rng, b, [
        { value: a - t, reason: 'Subtracting the days does not work; subtract the work per day: 1/t − 1/a.' },
        { value: (a * t) / (a + t), reason: 'That ADDS the daily rates; B\'s rate is the pair\'s rate MINUS A\'s rate.' },
        { value: 2 * t, reason: 'Twice the pair\'s time is only right if A and B work at the same speed.' },
      ], { unit: 'days', step: 1 });
      return question({ stem: `A and B together finish a job in ${fmt(t)} days. A alone takes ${a} days. How many days would B take alone?`,
        params: { a, t }, answer: b, unit: 'days', built,
        steps: [`Together they do 1/${fmt(t)} of the job per day; A does 1/${a}.`, `B per day = 1/${fmt(t)} − 1/${a}.`, `B alone = (${a} × ${fmt(t)}) ÷ (${a} − ${fmt(t)}) = ${fmt(b)}.`, `Answer: ${fmt(b, 'days')}.`] });
    },
  },
];
