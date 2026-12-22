#!/usr/bin/env node
// Builds the README charts from experiment/results/matrix as static SVGs, one
// light and one dark variant each (GitHub picks via <picture>).
//   node docs/build-charts.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RES = join(ROOT, 'experiment/results/matrix');
const OUT = join(ROOT, 'docs/img');
mkdirSync(OUT, { recursive: true });
const answers = JSON.parse(readFileSync(join(ROOT, 'testbed/answers.json'), 'utf8'));

const MODELS = [['claude-haiku-5-5', 'Haiku 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-sonnet-5-6', 'Sonnet 5.6'],
  ['claude-opus-5-5', 'Opus 5.5'], ['claude-opus-5-6', 'Opus 5.6'], ['claude-fable-5-2', 'Fable 5.2']];
const runs = [];
for (const dir of readdirSync(RES)) {
  if (dir.includes('.')) continue;
  const setup = dir.startsWith('with_skill') ? 'B' : 'A';
  const model = dir.replace(/^with(out)?_skill-/, '');
  for (const r of readdirSync(join(RES, dir))) {
    const g = JSON.parse(readFileSync(join(RES, dir, r, 'grading.json'), 'utf8'));
    const t = JSON.parse(readFileSync(join(RES, dir, r, 'timing.json'), 'utf8'));
    runs.push({ setup, model, aborted: !!g.run.findingsError, found: g.summary.passed, tokens: t.total_tokens / 1000, secs: t.total_duration_seconds, exps: g.expectations });
  }
}
const done = runs.filter((r) => !r.aborted);

const THEMES = {
  light: { surface: '#ffffff', text: '#191919', text2: '#666666', grid: '#e6e6e6', axis: '#bdbdbd', B: '#257de0', A: '#f47230',
    seq: ['#f2f2f2', '#cce3fd', '#9dc8f7', '#6aabf1', '#338ced', '#2370cd', '#1757ac'] },
  dark: { surface: '#191919', text: '#efefef', text2: '#9c9c9c', grid: '#2e2e2e', axis: '#4a4a4a', B: '#338ced', A: '#e76624',
    seq: ['#262626', '#0e3d7e', '#0f4a96', '#1757ac', '#1b64be', '#2370cd', '#338ced'] },
};
const FONT = `font-family="-apple-system,Segoe UI,Helvetica,Arial,sans-serif"`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

// ---------- chart 1: three small multiples (found / tokens / wall time) ----------
function resultsChart(th) {
  const W = 920, left = 150, top = 64, laneH = 18, rowH = 2 * laneH + 14, gap = 48;
  const panels = [
    { key: 'found', title: 'Bugs found (of 10)', max: 10, ticks: [0, 5, 10], fmt: (v) => v },
    { key: 'tokens', title: 'Tokens per run (thousands)', max: 400, ticks: [0, 100, 200, 300, 400], fmt: (v) => v },
    { key: 'secs', title: 'Wall time per run (s)', max: 150, ticks: [0, 50, 100, 150], fmt: (v) => v },
  ];
  const pw = (W - left - 20 - gap * (panels.length - 1)) / panels.length;
  const H = top + MODELS.length * rowH + 44;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>`;
  s += `<title>Probe skill vs screenshots only: bugs found, tokens and wall time per run, by model</title>`;
  s += `<rect width="${W}" height="${H}" fill="${th.surface}"/>`;
  // legend
  s += `<circle cx="${left + 6}" cy="20" r="5" fill="${th.B}"/><text x="${left + 16}" y="24" font-size="13" fill="${th.text}">Probe skill (B)</text>`;
  s += `<path d="M${left + 146},14 l6,6 l-6,6 l-6,-6z" fill="${th.A}"/><text x="${left + 158}" y="24" font-size="13" fill="${th.text}">Screenshots only (A)</text>`;
  s += `<text x="${W - 20}" y="24" font-size="12" fill="${th.text2}" text-anchor="end">each mark is one run · 3 runs per cell</text>`;
  panels.forEach((p, pi) => {
    const x0 = left + pi * (pw + gap), x = (v) => x0 + (Math.min(v, p.max) / p.max) * pw;
    s += `<text x="${x0}" y="${top - 12}" font-size="13" font-weight="600" fill="${th.text}">${esc(p.title)}</text>`;
    for (const t of p.ticks) {
      s += `<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${top + MODELS.length * rowH}" stroke="${th.grid}" stroke-width="1"/>`;
      s += `<text x="${x(t)}" y="${top + MODELS.length * rowH + 16}" font-size="11" fill="${th.text2}" text-anchor="middle">${p.fmt(t)}</text>`;
    }
    MODELS.forEach(([m], mi) => {
      for (const [li, setup] of [[0, 'B'], [1, 'A']]) {
        const cy = top + mi * rowH + 8 + li * laneH + laneH / 2;
        const vals = done.filter((r) => r.model === m && r.setup === setup).map((r) => r[p.key]);
        // jitter identical values sideways a little so 3 runs stay visible
        const seen = {};
        for (const v of vals) {
          const k = Math.round(x(v)); seen[k] = (seen[k] || 0) + 1;
          // spread repeated values inward so marks at the axis max stay inside the panel
          const dir = x(v) > x0 + pw - 20 ? -1 : 1;
          const cx = x(v) + dir * (seen[k] - 1) * 8;
          s += setup === 'B'
            ? `<circle cx="${cx}" cy="${cy}" r="5" fill="${th.B}" stroke="${th.surface}" stroke-width="2"><title>${esc(m)} B: ${Math.round(v * 10) / 10}</title></circle>`
            : `<path d="M${cx},${cy - 6} l6,6 l-6,6 l-6,-6z" fill="${th.A}" stroke="${th.surface}" stroke-width="2"><title>${esc(m)} A: ${Math.round(v * 10) / 10}</title></path>`;
        }
      }
    });
  });
  MODELS.forEach(([m, label], mi) => {
    const y = top + mi * rowH + 8;
    if (mi) s += `<line x1="20" x2="${W - 20}" y1="${y - 7}" y2="${y - 7}" stroke="${th.grid}"/>`;
    s += `<text x="20" y="${y + laneH + 4}" font-size="13" font-weight="600" fill="${th.text}">${esc(label)}</text>`;
    s += `<text x="${left - 12}" y="${y + laneH / 2 + 4}" font-size="11" fill="${th.text2}" text-anchor="end">probe</text>`;
    s += `<text x="${left - 12}" y="${y + laneH * 1.5 + 4}" font-size="11" fill="${th.text2}" text-anchor="end">shots</text>`;
  });
  const ab = runs.filter((r) => r.aborted).length;
  if (ab) s += `<text x="20" y="${H - 8}" font-size="11" fill="${th.text2}">${ab} aborted run omitted (Haiku A run 1 stopped after one denied command without viewing a page).</text>`;
  return s + '</svg>';
}

// ---------- chart 2: which bugs each setup catches ----------
const SHORT = {
  'toolbar-overflow': 'Toolbar overflows at 320/375px',
  'title-3-lines': 'Product title wraps to 3 lines',
  'truncate-wrong-end': 'File names cut at the end (.pdf hidden)',
  'header-covers-content': 'Fixed header covers the title',
  'gradient-contrast': 'Low contrast over a gradient',
  'offscale-gap': '18px gap (scale has 16/20)',
  'misaligned-field': 'Form field 2px off',
  'url-breaks-card': 'Long URL breaks the card',
  'rtl-truncation': 'Hebrew name cut at its start',
  'low-contrast-meta': 'Low contrast on white (2.56:1)',
};
function perBugChart(th) {
  const bugs = Object.entries(answers.files).flatMap(([f, s]) => s.bugs.map((b) => ({ file: f, ...b })));
  const cols = [...MODELS.map(([m, l]) => ({ label: l, sub: 'shots', rs: done.filter((r) => r.model === m && r.setup === 'A') })),
    { label: `All ${MODELS.length}`, sub: 'probe', rs: done.filter((r) => r.setup === 'B') }];
  const left = 330, top = 74, cw = 92, ch = 30, W = left + cols.length * cw + 24, H = top + bugs.length * ch + 40;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>`;
  s += `<title>Share of runs that found each planted bug, screenshots-only per model vs probe skill</title>`;
  s += `<rect width="${W}" height="${H}" fill="${th.surface}"/>`;
  s += `<text x="20" y="24" font-size="13" font-weight="600" fill="${th.text}">Runs that found each planted bug</text>`;
  s += `<text x="20" y="42" font-size="12" fill="${th.text2}">stronger blue = found more often · label = runs found / runs</text>`;
  cols.forEach((c, ci) => {
    const cx = left + ci * cw + cw / 2;
    if (ci === cols.length - 1) s += `<line x1="${left + ci * cw - 6}" x2="${left + ci * cw - 6}" y1="${top - 26}" y2="${top + bugs.length * ch}" stroke="${th.axis}"/>`;
    s += `<text x="${cx}" y="${top - 16}" font-size="12" font-weight="600" fill="${th.text}" text-anchor="middle">${esc(c.label)}</text>`;
    s += `<text x="${cx}" y="${top - 3}" font-size="11" fill="${th.text2}" text-anchor="middle">${c.sub}</text>`;
  });
  bugs.forEach((b, bi) => {
    const y = top + 4 + bi * ch;
    s += `<text x="20" y="${y + ch / 2 + 3}" font-size="12" fill="${th.text}">${esc(SHORT[b.id] || b.id)}</text>`;
    s += `<text x="${left - 10}" y="${y + ch / 2 + 2}" font-size="11" fill="${th.text2}" text-anchor="end">${esc(b.category)}</text>`;
    cols.forEach((c, ci) => {
      const n = c.rs.length, k = c.rs.filter((r) => r.exps.find((e) => e.text.includes(`: ${b.id} `))?.passed).length;
      const step = n ? Math.round((k / n) * (th.seq.length - 1)) : 0;
      const fill = th.seq[step];
      const light = th === THEMES.light ? step >= 4 : step >= 3;
      s += `<rect x="${left + ci * cw + 1}" y="${y + 1}" width="${cw - 2}" height="${ch - 2}" rx="4" fill="${fill}"><title>${esc(b.id)} · ${esc(c.label)} ${c.sub}: ${k}/${n}</title></rect>`;
      s += `<text x="${left + ci * cw + cw / 2}" y="${y + ch / 2 + 4}" font-size="12" text-anchor="middle" fill="${light ? '#ffffff' : th.text}">${k}/${n}</text>`;
    });
  });
  return s + '</svg>';
}

for (const [name, th] of Object.entries(THEMES)) {
  writeFileSync(join(OUT, `results-${name}.svg`), resultsChart(th));
  writeFileSync(join(OUT, `per-bug-${name}.svg`), perBugChart(th));
}
console.log('wrote', readdirSync(OUT).filter((f) => f.endsWith('.svg')).join(' '));
