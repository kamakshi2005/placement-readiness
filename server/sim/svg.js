// Phase 5: tiny dependency-free SVG charts (line chart, grouped dot chart with 95 % CI whiskers).
// GitHub shows SVG files in a README as images: no hover, so values are direct-labelled where it matters
// and every chart also has a table in the write-up. Colours: the validated reference categorical palette,
// in fixed order (slot follows the series, never its rank), with its own dark-mode steps.
const PALETTE = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c'],
};
const W = 760;
const FONT = "font-family: -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function style(nSeries) {
  const vars = (mode) => PALETTE[mode].slice(0, Math.max(1, nSeries)).map((c, i) => `--s${i}: ${c};`).join(' ');
  return `<style>
  svg { --surface: #fcfcfb; --ink: #0b0b0b; --ink2: #52514e; --grid: #e6e5e0; --ref: #b3261e; ${vars('light')} }
  @media (prefers-color-scheme: dark) { svg { --surface: #1a1a19; --ink: #f0efec; --ink2: #c3c2b7; --grid: #3a3936; --ref: #f2867f; ${vars('dark')} } }
  text { ${FONT}; fill: var(--ink2); font-size: 12px; }
  .title { fill: var(--ink); font-size: 15px; font-weight: 600; }
  .label { fill: var(--ink); font-size: 12px; }
  .grid { stroke: var(--grid); stroke-width: 1; }
</style>`;
}

function niceTicks(lo, hi, n = 5) {
  const span = hi - lo || 1;
  const step0 = span / n;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const ticks = [];
  // first tick at or below lo, last tick at or above hi, so no data point falls outside the axis
  for (let j = Math.floor(lo / step + 1e-9); j <= Math.ceil(hi / step - 1e-9); j++) ticks.push(j * step);
  return { ticks, step };
}
const fmt = (v, step) => (step >= 1 ? String(Math.round(v)) : v.toFixed(Math.min(4, Math.max(0, -Math.floor(Math.log10(step))))));
const fmtTick = (v, step, pct) => (pct ? `${fmt(v * 100, step * 100)} %` : fmt(v, step));

function legend(series, y) {
  let x = 64;
  return series
    .map((s, i) => {
      const out = `<g><rect x="${x}" y="${y - 9}" width="12" height="12" rx="3" fill="var(--s${s.slot ?? i})"/><text x="${x + 18}" y="${y + 1}" class="label">${esc(s.name)}</text></g>`;
      x += 30 + s.name.length * 7;
      return out;
    })
    .join('\n');
}

/**
 * @param series  [{ name, slot?, points: [[x, y], …], band?: [[x, lo, hi], …] }]
 */
export function lineChart({ title, subtitle = '', xLabel, yLabel, series, yMin = 0, yMax, pct = false, height = 380 }) {
  const m = { l: 64, r: 120, t: 78, b: 50 };
  const xs = series.flatMap((s) => s.points.map((p) => p[0]));
  const ys = series.flatMap((s) => [...s.points.map((p) => p[1]), ...(s.band || []).map((b) => b[2])]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const yt = niceTicks(yMin, yMax ?? Math.max(...ys) * 1.05);
  const y1 = yt.ticks.at(-1);
  const X = (v) => m.l + ((v - x0) / (x1 - x0 || 1)) * (W - m.l - m.r);
  const Y = (v) => height - m.b - ((v - yMin) / (y1 - yMin || 1)) * (height - m.t - m.b);
  const xt = niceTicks(x0, x1, Math.min(10, x1 - x0));
  const grid = yt.ticks.map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${fmtTick(v, yt.step, pct)}</text>`).join('\n');
  const xaxis = xt.ticks.filter((v) => v >= x0 && v <= x1).map((v) => `<text x="${X(v)}" y="${height - m.b + 18}" text-anchor="middle">${fmt(v, xt.step)}</text>`).join('\n');
  // end labels, nudged apart so they never overlap
  const ends = series.map((s, i) => ({ i, y: Y(s.points.at(-1)[1]), s })).sort((a, b) => a.y - b.y);
  for (let j = 1; j < ends.length; j++) if (ends[j].y - ends[j - 1].y < 15) ends[j].y = ends[j - 1].y + 15;
  const lines = series
    .map((s, i) => {
      const c = `var(--s${s.slot ?? i})`;
      const band = s.band ? `<path d="M${s.band.map((b) => `${X(b[0])},${Y(b[2])}`).join('L')}L${[...s.band].reverse().map((b) => `${X(b[0])},${Y(b[1])}`).join('L')}Z" fill="${c}" opacity="0.15"/>` : '';
      const d = s.points.map((p, j) => `${j ? 'L' : 'M'}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join('');
      return `<g>${band}<path d="${d}" fill="none" stroke="${c}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></g>`;
    })
    .join('\n');
  const labels = ends.map((e) => `<text x="${W - m.r + 8}" y="${e.y + 4}" class="label">${esc(e.s.name)}</text>`).join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" role="img" aria-label="${esc(title)}">
${style(series.length)}
<rect width="${W}" height="${height}" fill="var(--surface)" rx="8"/>
<text x="${m.l}" y="26" class="title">${esc(title)}</text>
<text x="${m.l}" y="44">${esc(subtitle)}</text>
${legend(series.map((s, i) => ({ ...s, slot: s.slot ?? i })), 64)}
${grid}
${xaxis}
<text x="${(m.l + W - m.r) / 2}" y="${height - 12}" text-anchor="middle">${esc(xLabel)}</text>
<text x="16" y="${(m.t + height - m.b) / 2}" text-anchor="middle" transform="rotate(-90 16 ${(m.t + height - m.b) / 2})">${esc(yLabel)}</text>
${lines}
${labels}
</svg>
`;
}

/**
 * Grouped dot chart with 95 % CI whiskers.
 * @param groups  [{ label, values: [{ name, slot?, point, lo, hi }] }]  (same series order in every group)
 * @param refLine { value, label }  optional horizontal reference (e.g. a pre-registered limit)
 */
export function dotChart({ title, subtitle = '', yLabel, groups, refLine = null, yMin = 0, yMax, pct = false, height = 400 }) {
  const m = { l: 64, r: 24, t: 84, b: 64 };
  const names = groups[0].values.map((v, i) => ({ name: v.name, slot: v.slot ?? i }));
  const all = groups.flatMap((g) => g.values.flatMap((v) => [v.hi ?? v.point, v.point]));
  const yt = niceTicks(Math.min(yMin, ...groups.flatMap((g) => g.values.map((v) => v.lo ?? v.point))), Math.max(yMax ?? 0, ...all, refLine?.value ?? 0) * 1.08);
  const ylo = yt.ticks[0], y1 = yt.ticks.at(-1);
  const Y = (v) => height - m.b - ((v - ylo) / (y1 - ylo || 1)) * (height - m.t - m.b);
  const gw = (W - m.l - m.r) / groups.length;
  const grid = yt.ticks.map((v) => `<line class="grid" x1="${m.l}" x2="${W - m.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${m.l - 8}" y="${Y(v) + 4}" text-anchor="end">${fmtTick(v, yt.step, pct)}</text>`).join('\n');
  const body = groups
    .map((g, gi) => {
      const cx = m.l + gw * gi + gw / 2;
      const span = Math.min(gw * 0.7, names.length * 14);
      const dots = g.values
        .map((v, vi) => {
          const x = cx - span / 2 + (names.length === 1 ? span / 2 : (vi * span) / (names.length - 1));
          const c = `var(--s${v.slot ?? vi})`;
          const whisker = v.lo != null ? `<line x1="${x}" x2="${x}" y1="${Y(v.lo)}" y2="${Y(v.hi)}" stroke="${c}" stroke-width="2" stroke-linecap="round"/>` : '';
          return `<g>${whisker}<circle cx="${x}" cy="${Y(v.point)}" r="4.5" fill="${c}" stroke="var(--surface)" stroke-width="2"><title>${esc(`${g.label} · ${v.name}: ${v.point}${v.lo != null ? ` [${v.lo}, ${v.hi}]` : ''}`)}</title></circle></g>`;
        })
        .join('');
      const [l1, l2] = String(g.label).split('\n');
      return `<g>${dots}<text x="${cx}" y="${height - m.b + 18}" text-anchor="middle" class="label">${esc(l1)}</text>${l2 ? `<text x="${cx}" y="${height - m.b + 33}" text-anchor="middle">${esc(l2)}</text>` : ''}</g>`;
    })
    .join('\n');
  const ref = refLine
    ? `<g><line x1="${m.l}" x2="${W - m.r}" y1="${Y(refLine.value)}" y2="${Y(refLine.value)}" stroke="var(--ref)" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${W - m.r}" y="${Y(refLine.value) - 6}" text-anchor="end" style="fill: var(--ref)">${esc(refLine.label)}</text></g>`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${height}" width="${W}" height="${height}" role="img" aria-label="${esc(title)}">
${style(names.length)}
<rect width="${W}" height="${height}" fill="var(--surface)" rx="8"/>
<text x="${m.l}" y="26" class="title">${esc(title)}</text>
<text x="${m.l}" y="44">${esc(subtitle)}</text>
${legend(names, 66)}
${grid}
<text x="16" y="${(m.t + height - m.b) / 2}" text-anchor="middle" transform="rotate(-90 16 ${(m.t + height - m.b) / 2})">${esc(yLabel)}</text>
${ref}
${body}
</svg>
`;
}
