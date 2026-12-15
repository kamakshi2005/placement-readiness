// Phase 7: every text/background pair the design allows must reach WCAG AA (4.5:1 for text),
// graphics 3:1 (WCAG 1.4.11). Colours come from src/theme/tokens.js, the same file Tailwind uses.
import test from 'node:test';
import assert from 'node:assert/strict';
import { colors, TEXT_PAIRS, GRAPHIC_PAIRS, FORBIDDEN_PAIRS } from '../src/theme/tokens.js';

const hex = (name) => {
  const [k, sub] = name.split('.');
  const v = colors[k];
  return typeof v === 'string' ? v : v[sub ?? 'DEFAULT'];
};
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
export const contrast = (a, b) => {
  const [x, y] = [lum(hex(a)), lum(hex(b))].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

test('allowed text pairs reach 4.5:1', () => {
  for (const [fg, bg] of TEXT_PAIRS) assert.ok(contrast(fg, bg) >= 4.5, `${fg} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
});
test('graphics (bars, borders on dark panels) reach 3:1', () => {
  for (const [fg, bg] of GRAPHIC_PAIRS) assert.ok(contrast(fg, bg) >= 3, `${fg} on ${bg}: ${contrast(fg, bg).toFixed(2)}`);
});
test('forbidden pairs really fail (keeps the list honest)', () => {
  for (const [fg, bg] of FORBIDDEN_PAIRS) assert.ok(contrast(fg, bg) < 4.5);
});
