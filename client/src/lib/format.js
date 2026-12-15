// Small text helpers shared by every screen (Phase 7). Pure functions: unit-tested in client/test/format.test.js.

/** "1 question", "3 questions"; irregular plurals via the third argument ("1 summary", "2 summaries") */
export function plural(n, word, pluralWord = `${word}s`) {
  return `${n} ${Math.abs(n) === 1 ? word : pluralWord}`;
}

/** 0.724 -> "72%" */
export const pct = (p) => (p == null || Number.isNaN(p) ? '–' : `${Math.round(p * 100)}%`);

/** Mastery with its range: "72% · likely 64–80%" (the range is the middle 80 % over plausible settings) */
export function masteryText(p, range) {
  if (p == null) return 'Not practised yet';
  if (!range || range.low == null) return pct(p);
  return `${pct(p)} · likely ${Math.round(range.low * 100)}–${Math.round(range.high * 100)}%`;
}

export const WIDE_RANGE = 0.3; // wider than 30 points -> explain it in plain words

/** Plain-language hint for an uncertain estimate (null when nothing needs saying) */
export function rangeHint({ range, answers } = {}) {
  if (!answers) return 'Starting estimate: no answers yet.';
  if (range && range.high - range.low > WIDE_RANGE) return "We're still unsure: answer a few more to narrow this.";
  return null;
}

/**
 * Gentle wording for a mastery change (Phase 7 addition A). Numbers stay honest; a big drop gets an
 * encouraging line that shows the way back, never alarming words.
 */
export const BIG_DROP = 0.15;
export function changeMessage(name, before, after) {
  if (before == null || after == null) return null;
  const d = after - before;
  if (d <= -BIG_DROP) return `One slip on ${name} — a couple of right answers will bring it back up.`;
  if (d < -0.005) return `${name} dipped a little. That's normal while you practise.`;
  if (d >= BIG_DROP) return `Nice progress on ${name}.`;
  if (d > 0.005) return `${name} is moving up.`;
  return null;
}
