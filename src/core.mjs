import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { pixelContrast } from './pixels.mjs';
import { snapshot, lint } from './lint.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const INPAGE = readFileSync(join(HERE, 'inpage.js'), 'utf8');

export const ALL_PROBES = ['overflow', 'lines', 'truncated', 'occluded', 'contrast', 'lint'];
export const WIDTHS = [320, 375, 768, 1024, 1440];
export const FIXTURES = {
  empty: '',
  one: 'W',
  long: 'The quarterly infrastructure review has been moved to accommodate the visiting delegation from the regional office next week',
  url: 'https://example.com/' + 'a1b2c3d4e5'.repeat(18),
  german: 'Rechtsschutzversicherungsgesellschaften Donaudampfschifffahrtsgesellschaftskapitän',
  cjk: '国際化対応のテキストレイアウト検証用の長い日本語の文章です。中文排版测试内容。',
  rtl: 'שלום עולם — بيانات المستخدم الكاملة',
  emoji: '👩‍👩‍👧‍👦 👨🏽‍💻 🏳️‍🌈 Family 🧑‍🤝‍🧑 👍🏿',
};

// Universal probes (overflow, truncated, occluded, contrast) always run.
// House rules (lines, lint) run only when a config sets their parameters,
// because on real sites "title <= 2 lines" or a spacing scale is project-specific.
export const DEFAULTS = {
  maxLines: null,
  titleSelector: 'h1,h2,h3,h4,h5,h6,[class*="title"]',
  occludedMin: 0.05,
  maxFontSizes: null,
  alignTolerance: null,
  spacingScale: null,
  colorTokens: null,
  allowStartTruncation: null,
  slot: '[data-slot]',
  height: 800,
};

export function loadConfig(path, pageFile) {
  let p = path;
  if (!p && pageFile && existsSync(pageFile)) {
    // look for layout-probe.config.json next to the page, then upwards
    for (let d = dirname(resolve(pageFile)); d !== dirname(d); d = dirname(d)) {
      const c = join(d, 'layout-probe.config.json');
      if (existsSync(c)) { p = c; break; }
    }
  }
  const cfg = { ...DEFAULTS, ...(p ? JSON.parse(readFileSync(p, 'utf8')) : {}) };
  cfg.configPath = p || null;
  return cfg;
}

export function findChromium() {
  if (process.env.LAYOUT_PROBE_CHROMIUM) return process.env.LAYOUT_PROBE_CHROMIUM;
  // Prefer a Nix-store headless shell (fast, already patched for NixOS); never download.
  try {
    const hits = readdirSync('/nix/store').filter((n) => n.endsWith('-playwright-chromium-headless-shell'));
    for (const h of hits) {
      const p = `/nix/store/${h}/chrome-headless-shell-linux64/chrome-headless-shell`;
      if (existsSync(p)) return p;
    }
  } catch {}
  for (const bin of ['chromium', 'chromium-browser', 'google-chrome']) {
    try { return execSync(`command -v ${bin}`, { encoding: 'utf8' }).trim(); } catch {}
  }
  throw new Error('No Chromium found. Set LAYOUT_PROBE_CHROMIUM to a Chromium/Chrome binary.');
}

export async function launch() {
  return chromium.launch({ executablePath: findChromium(), args: ['--font-render-hinting=none', '--hide-scrollbars'] });
}

export const toUrl = (page) => (/^[a-z]+:\/\//i.test(page) ? page : pathToFileURL(resolve(page)).href);

export async function openPage(browser, url, width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, bypassCSP: true, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  await page.goto(url, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts && document.fonts.ready);
  await page.addScriptTag({ content: INPAGE });
  return page;
}

// Collapse repeats: the same contrast colour pair, or the same probe+selector+message,
// becomes one record with count and up to 5 ids. Real pages repeat components a lot.
export function group(fails) {
  const m = new Map();
  for (const f of fails) {
    const k = f.probe === 'contrast' && !f.ok
      ? JSON.stringify(['contrast', f.fg, f.bg ?? f.fgRendered, f.need, !!f.pixelBased])
      : JSON.stringify([f.probe, f.rule, f.sel, f.msg && f.msg.replace(/[\d.]+/g, '#'), f.ok]);
    const g = m.get(k);
    if (!g) m.set(k, { ...f, count: 1, ids: f.id != null ? [f.id] : [] });
    else { g.count++; if (f.id != null && g.ids.length < 5) g.ids.push(f.id); }
  }
  return [...m.values()].map((g) => { if (g.count === 1) { delete g.count; delete g.ids; } return g; });
}

// One pass of all requested probes on an open page.
export async function probe(page, cfg, probes, opts = {}) {
  const o = { ...cfg, probes, selector: opts.selector || 'body', explicit: !!opts.selector && opts.selector !== 'body', all: !!opts.all };
  const { results, pixel, scope } = await page.evaluate((o) => window.__lp.run(o), o);
  for (const item of pixel) {
    const r = await pixelContrast(page, item);
    if (!r.ok || opts.all) results.push(r);
  }
  if (probes.includes('lint')) {
    const nodes = await snapshot(page);
    const sels = await page.evaluate((ids) => Object.fromEntries(ids.map((id) => [id, window.__lp.selOf(id)])), scope);
    results.push(...lint(nodes, scope, { ...cfg, selOf: (id) => sels[id] }));
  }
  return opts.raw ? results : group(results);
}

const keyOf = (f) => JSON.stringify([f.probe, f.rule, f.sel, f.axis, f.side, f.msg && f.msg.replace(/[\d.]+/g, '#'), f.fixture]);

// Merge identical failures across widths into one record with vw: [..].
export function merge(fails) {
  const m = new Map();
  for (const f of fails) {
    const k = keyOf(f);
    if (!m.has(k)) m.set(k, { ...f, vw: [f.vw] });
    else if (!m.get(k).vw.includes(f.vw)) m.get(k).vw.push(f.vw);
  }
  return [...m.values()].map((f) => { if (f.ok === undefined) delete f.ok; return f; });
}

export async function runMatrix(browser, url, cfg, { widths = WIDTHS, fixtures = ['original', ...Object.keys(FIXTURES)], probes = ALL_PROBES, selector, all } = {}) {
  const fails = [];
  let slots = null;
  for (const w of widths) {
    for (const fx of fixtures) {
      const page = await openPage(browser, url, w, cfg.height);
      let ps = probes;
      if (fx !== 'original') {
        if (slots === null) slots = await page.evaluate((s) => document.querySelectorAll(s).length, cfg.slot);
        if (!slots) { await page.context().close(); continue; }
        await page.evaluate(([s, t]) => window.__lp.applyFixture(s, t), [cfg.slot, FIXTURES[fx]]);
        // lines/lint judge the design's own content; fixtures stress robustness
        ps = probes.filter((p) => !['lines', 'lint'].includes(p));
      }
      for (const f of await probe(page, cfg, ps, { selector, all })) fails.push(fx === 'original' ? { ...f, vw: w } : { ...f, vw: w, fixture: fx });
      await page.context().close();
    }
  }
  return merge(fails);
}
