#!/usr/bin/env node
// Real-world charts (light + dark SVG):
//  1. funnel: findings printed per site at v0 / v1 / v2 (log scale)
//  2. triage: v2 findings by probe, split real / debatable / noise
//   node docs/build-realworld-charts.mjs
import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RW = join(ROOT, 'experiment/realworld');
const OUT = join(ROOT, 'docs/img');
mkdirSync(OUT, { recursive: true });
const FONT = `font-family="-apple-system,Segoe UI,Helvetica,Arial,sans-serif"`;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

const TH = {
  light: { surface: '#ffffff', text: '#191919', text2: '#666666', grid: '#e6e6e6', axis: '#bdbdbd',
    stages: ['#9dc8f7', '#519ced', '#2370cd', '#0e3d7e'], real: '#257de0', deb: '#a3a3a3', noise: '#f47230' },
  dark: { surface: '#191919', text: '#efefef', text2: '#9c9c9c', grid: '#2e2e2e', axis: '#4a4a4a',
    stages: ['#1757ac', '#2370cd', '#519ced', '#b6d5f8'], real: '#338ced', deb: '#6b6b6b', noise: '#e76624' },
};

const sum = (v) => JSON.parse(readFileSync(join(RW, v, 'summary.json'), 'utf8')).summary;
const versions = ['v0', 'v1', 'v2', 'v3'];
const S = Object.fromEntries(versions.map((v) => [v, sum(v)]));
const sites = [...new Set(S.v0.map((r) => r.name))];
const total = (v, site) => S[v].filter((r) => r.name === site).reduce((a, r) => a + (r.fails || 0), 0);
const NAMES = { wikipedia: 'Wikipedia article', hackernews: 'Hacker News', 'github-repo': 'GitHub repo page', mdn: 'MDN docs page',
  'gov-uk': 'GOV.UK home', 'bbc-news': 'BBC News', stripe: 'Stripe home', nixos: 'nixos.org', tailwind: 'tailwindcss.com', linear: 'linear.app' };

function funnel(th) {
  const order = [...sites].sort((a, b) => total('v0', b) - total('v0', a));
  const left = 170, right = 30, top = 70, rowH = 28, W = 860, H = top + order.length * rowH + 50;
  const lo = 1, hi = 1000, pw = W - left - right;
  const x = (v) => left + (Math.log10(Math.max(v, lo)) / Math.log10(hi)) * pw; // log scale; 0 drawn at 1
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>`;
  s += `<title>Findings printed per site (375 + 1280px) at each version of the probes</title><rect width="${W}" height="${H}" fill="${th.surface}"/>`;
  s += `<text x="20" y="24" font-size="13" font-weight="600" fill="${th.text}">Findings printed per page (375px + 1280px), log scale</text>`;
  const leg = [['v0 first run', 0], ['v1 house rules opt-in, grouping', 1], ['v2 in-flow overflow', 2], ['v3 triage-driven fixes', 3]];
  let lx = 20;
  for (const [t, i] of leg) { s += `<circle cx="${lx + 5}" cy="44" r="5" fill="${th.stages[i]}"/><text x="${lx + 14}" y="48" font-size="12" fill="${th.text}">${esc(t)}</text>`; lx += 14 + t.length * 6.3 + 18; }
  for (const t of [1, 3, 10, 30, 100, 300, 1000]) {
    s += `<line x1="${x(t)}" x2="${x(t)}" y1="${top}" y2="${top + order.length * rowH}" stroke="${th.grid}"/>`;
    s += `<text x="${x(t)}" y="${top + order.length * rowH + 16}" font-size="11" fill="${th.text2}" text-anchor="middle">${t}</text>`;
  }
  order.forEach((site, i) => {
    const y = top + i * rowH + rowH / 2;
    const v = versions.map((k) => total(k, site));
    s += `<text x="20" y="${y + 4}" font-size="12" fill="${th.text}">${esc(NAMES[site] || site)}</text>`;
    s += `<line x1="${x(Math.max(...v))}" x2="${x(Math.min(...v))}" y1="${y}" y2="${y}" stroke="${th.axis}" stroke-width="2"/>`;
    v.forEach((n, k) => { s += `<circle cx="${x(n)}" cy="${y}" r="6" fill="${th.stages[k]}" stroke="${th.surface}" stroke-width="2"><title>${esc(site)} ${versions[k]}: ${n}</title></circle>`; });
    s += `<text x="${x(v[0]) + 10}" y="${y + 4}" font-size="11" fill="${th.text2}">${v[0]}</text>`;
    s += `<text x="${x(v[3]) - 10}" y="${y + 4}" font-size="11" fill="${th.text}" text-anchor="end">${v[3]}</text>`;
  });
  s += `<text x="20" y="${H - 8}" font-size="11" fill="${th.text2}">Live pages, ${S.v0[0] ? JSON.parse(readFileSync(join(RW, 'v0/summary.json'))).date : ''}. Pages change between loads, so versions are compared on the same sites, not identical DOMs.</text>`;
  return s + '</svg>';
}

function triageChart(th) {
  const load = (v, ex = []) => {
    const dir = join(RW, v, 'triage');
    return existsSync(dir) ? readdirSync(dir).filter((f) => !ex.includes(f)).flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8'))) : [];
  };
  // v2's Linear@375 capture loaded without CSS: excluded (see docs/REAL-WORLD.md)
  const sets = [['v2', load('v2', ['linear-375.json'])], ['v3', load('v3')]];
  if (!sets[1][1].length) return null;
  const probes = ['contrast', 'overflow', 'truncated', 'occluded', 'all'];
  const rows = probes.flatMap((p) => sets.map(([v, r]) => {
    const x = p === 'all' ? r : r.filter((f) => f.probe === p);
    return { p, v, n: x.length, real: x.filter((f) => f.verdict === 'real').length, deb: x.filter((f) => f.verdict === 'debatable').length, noise: x.filter((f) => f.verdict === 'noise').length };
  }));
  const left = 150, top = 70, rowH = 26, gapG = 12, W = 860, right = 150, pw = W - left - right;
  const max = Math.max(...rows.map((r) => r.n));
  const H = top + rows.length * rowH + probes.length * gapG + 20;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" ${FONT}>`;
  s += `<title>Triage of real-world findings by probe, v2 vs v3: real, debatable, noise</title><rect width="${W}" height="${H}" fill="${th.surface}"/>`;
  s += `<text x="20" y="24" font-size="13" font-weight="600" fill="${th.text}">Every finding on 10 live sites, checked on a crop (bar length = number of findings)</text>`;
  let lx = 20;
  for (const [t, c] of [['real: a reviewer would file it', th.real], ['debatable: right, but defensible or minor', th.deb], ['noise: probe misfired or text is decorative', th.noise]]) {
    s += `<rect x="${lx}" y="38" width="12" height="12" rx="3" fill="${c}"/><text x="${lx + 18}" y="48" font-size="12" fill="${th.text}">${esc(t)}</text>`; lx += 18 + t.length * 6.1 + 18;
  }
  let y = top;
  rows.forEach((d, i) => {
    if (i && i % 2 === 0) y += gapG;
    if (d.p === 'all' && d.v === 'v2') s += `<line x1="20" x2="${W - 20}" y1="${y - gapG / 2}" y2="${y - gapG / 2}" stroke="${th.axis}"/>`;
    if (d.v === 'v2') s += `<text x="20" y="${y + 17}" font-size="12" font-weight="${d.p === 'all' ? 600 : 400}" fill="${th.text}">${esc(d.p === 'all' ? 'all probes' : d.p)}</text>`;
    s += `<text x="${left - 10}" y="${y + 17}" font-size="11" fill="${th.text2}" text-anchor="end">${d.v}</text>`;
    let x0 = left;
    for (const [k, c] of [['real', th.real], ['deb', th.deb], ['noise', th.noise]]) {
      if (!d[k]) continue;
      const w = (d[k] / max) * pw;
      s += `<rect x="${x0}" y="${y + 4}" width="${Math.max(w - 2, 1.5)}" height="${rowH - 8}" rx="3" fill="${c}"><title>${esc(d.p)} ${d.v} ${k}: ${d[k]} of ${d.n}</title></rect>`;
      if (w > 30) s += `<text x="${x0 + 5}" y="${y + 17}" font-size="11" fill="${k === 'deb' && th === TH.light ? '#191919' : '#ffffff'}">${d[k]}</text>`;
      x0 += w;
    }
    s += `<text x="${x0 + 8}" y="${y + 17}" font-size="11" fill="${th.text}">${d.n ? Math.round((d.real / d.n) * 100) : 0}% real · ${d.n}</text>`;
    y += rowH;
  });
  return s + '</svg>';
}

for (const [name, th] of Object.entries(TH)) {
  writeFileSync(join(OUT, `realworld-funnel-${name}.svg`), funnel(th));
  const t = triageChart(th);
  if (t) writeFileSync(join(OUT, `realworld-triage-${name}.svg`), t);
}
console.log('wrote', readdirSync(OUT).filter((f) => f.startsWith('realworld')).join(' '));
