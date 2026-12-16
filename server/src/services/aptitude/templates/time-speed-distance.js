// Time, Speed & Distance: easy km/h to m/s · medium average speed both ways · hard train crossing a platform
import { rngFor, buildOptions, question, fmt, isClean, article } from './_shared.js';

export default [
  {
    id: 'tsd-convert', topic: 'time-speed-distance', level: 'easy', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const ms = rng.int(2, 30);
      const kmh = (ms * 18) / 5;
      const vehicle = rng.pick(['A car', 'A scooter', 'A bus', 'A cyclist', 'A train']);
      const built = buildOptions(rng, ms, [
        { value: (kmh * 18) / 5, reason: 'km/h to m/s is × 5/18 (the number gets SMALLER); × 18/5 goes the other way.' },
        { value: kmh / 60, reason: 'Dividing by 60 changes hours to minutes only; metres and seconds both change.' },
        { value: kmh, reason: 'The number has to change when the unit changes: multiply by 5/18.' },
      ], { unit: 'm/s', step: 1 });
      return question({ stem: `${vehicle} moves at ${fmt(kmh)} km/h. What is its speed in metres per second?`,
        params: { kmh }, answer: ms, unit: 'm/s', built,
        steps: ['1 km = 1000 m and 1 hour = 3600 s, so 1 km/h = 1000/3600 = 5/18 m/s.', `${fmt(kmh)} × 5/18.`, `= ${fmt(ms)}.`, `Answer: ${fmt(ms, 'm/s')}.`] });
    },
  },
  {
    id: 'tsd-average', topic: 'time-speed-distance', level: 'medium', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      let x, y;
      do {
        x = rng.int(10, 70);
        y = rng.int(10, 80);
      } while (x === y || !isClean((2 * x * y) / (x + y)));
      const ans = (2 * x * y) / (x + y);
      const built = buildOptions(rng, ans, [
        { value: (x + y) / 2, reason: 'The plain average of the speeds is a trap: you spend longer at the slower speed.' },
        { value: (x * y) / (x + y), reason: 'The formula is 2xy ÷ (x + y): the factor 2 is missing.' },
        { value: Math.max(x, y) - Math.min(x, y), reason: 'The difference of the speeds is not an average.' },
      ], { unit: 'km/h', step: 1 });
      return question({ stem: `A person drives to a town at ${x} km/h and returns by the same road at ${y} km/h. What is the average speed for the whole trip?`,
        params: { x, y }, answer: ans, unit: 'km/h', built,
        steps: ['The distance is the same both ways, so the average speed is 2xy ÷ (x + y).', `2 × ${x} × ${y} = ${2 * x * y} and ${x} + ${y} = ${x + y}.`, `${2 * x * y} ÷ ${x + y} = ${fmt(ans)}.`, `Answer: ${fmt(ans, 'km/h')}.`] });
    },
  },
  {
    id: 'tsd-platform', topic: 'time-speed-distance', level: 'hard', version: 1,
    generate(seed) {
      const rng = rngFor(seed);
      const ms = rng.pick([10, 15, 20, 25, 30]);
      const kmh = (ms * 18) / 5;
      const t = rng.int(12, 40);
      const total = ms * t;
      const L = 10 * rng.int(8, Math.floor((total * 0.7) / 10));
      const P = total - L;
      const built = buildOptions(rng, P, [
        { value: total, reason: `In ${t} s the train covers its own length PLUS the platform: subtract the train's ${L} m.` },
        { value: total + L, reason: `The train's length is part of the ${total} m covered, so subtract it.` },
        { value: kmh * t - L, reason: 'The speed must be in m/s first (× 5/18) before multiplying by seconds.' },
      ], { unit: 'm', step: 10 });
      return question({ stem: `${article(L) === 'an' ? 'An' : 'A'} ${L} m long train moving at ${fmt(kmh)} km/h crosses a platform in ${t} seconds. How long is the platform?`,
        params: { L, kmh, t }, answer: P, unit: 'm', built,
        steps: [`Speed = ${fmt(kmh)} × 5/18 = ${ms} m/s.`, `Distance in ${t} s = ${ms} × ${t} = ${total} m (train + platform).`, `Platform = ${total} − ${L} = ${fmt(P)}.`, `Answer: ${fmt(P, 'm')}.`] });
    },
  },
];
