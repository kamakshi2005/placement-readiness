// Phase 7 (D1): the formulas behind the aptitude topic cards, as plain functions.
// Each topic card names the function behind each formula; test/aptitude.cards.test.js recomputes every card's
// worked example with these functions, so a card's numbers can never silently be wrong.
// (The question templates have their own arithmetic and are checked by independent solvers in the tests.)

export const round2 = (x) => Math.round(x * 100) / 100;

export const gcd = (a, b) => (b === 0 ? Math.abs(a) : gcd(b, a % b));
export const lcm = (a, b) => (a / gcd(a, b)) * b;

export const FORMULAS = {
  // Percentages
  percentOf: (p, x) => round2((p / 100) * x),
  percentChange: (oldV, newV) => round2(((newV - oldV) / oldV) * 100),
  successiveChange: (a, b) => round2(a + b + (a * b) / 100), // a % then b % (use negatives for decreases)

  // Profit & loss
  profitPercent: (cp, sp) => round2(((sp - cp) / cp) * 100),
  sellingPrice: (cp, profitPct) => round2(cp * (1 + profitPct / 100)),
  costFromSelling: (sp, profitPct) => round2(sp / (1 + profitPct / 100)),
  priceAfterDiscount: (mp, discountPct) => round2(mp * (1 - discountPct / 100)),

  // Ratio & proportion
  missingTerm: (a, b, c) => round2((b * c) / a), // a : b = c : d  =>  a × d = b × c  =>  d = b × c ÷ a
  shareOf: (total, part, ...parts) => round2((total * part) / [part, ...parts].reduce((s, x) => s + x, 0)),

  // Averages
  average: (...xs) => round2(xs.reduce((s, x) => s + x, 0) / xs.length),
  addedValue: (n, oldAvg, newAvg) => round2((n + 1) * newAvg - n * oldAvg), // the (n+1)-th value that moved the average

  // Number system
  hcf: (...xs) => xs.reduce((a, b) => gcd(a, b)),
  lcm: (...xs) => xs.reduce((a, b) => lcm(a, b)),

  // Simple & compound interest
  simpleInterest: (p, r, t) => round2((p * r * t) / 100),
  compoundAmount: (p, r, t) => round2(p * (1 + r / 100) ** t),
  compoundInterest: (p, r, t) => round2(p * (1 + r / 100) ** t - p),

  // Time & work
  daysTogether: (a, b) => round2((a * b) / (a + b)),
  menDays: (m1, d1, m2) => round2((m1 * d1) / m2), // same work: men × days stays the same

  // Time, speed & distance
  kmphToMps: (v) => round2((v * 5) / 18),
  averageSpeedTwoWays: (x, y) => round2((2 * x * y) / (x + y)), // same distance at x and at y
  timeTaken: (distance, speed) => round2(distance / speed),
};
