#!/usr/bin/env node
// Runs layout-probe against live public sites to see how it behaves outside
// the testbed: runtime, how much it prints, and what it flags per probe.
// Saves raw failures + a Set-of-Mark screenshot per site/width for triage.
//   node experiment/realworld.mjs [--widths 375,1280] [--only name]
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, openPage, probe, group, DEFAULTS } from '../src/core.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'realworld', process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'latest');
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };

export const SITES = [
  ['wikipedia', 'https://en.wikipedia.org/wiki/Cascading_Style_Sheets'],
  ['hackernews', 'https://news.ycombinator.com/'],
  ['github-repo', 'https://github.com/hzmmohamed/layout-probe'],
  ['mdn', 'https://developer.mozilla.org/en-US/docs/Web/CSS/overflow'],
  ['gov-uk', 'https://www.gov.uk/'],
  ['bbc-news', 'https://www.bbc.com/news'],
  ['stripe', 'https://stripe.com/'],
  ['nixos', 'https://nixos.org/'],
  ['tailwind', 'https://tailwindcss.com/'],
  ['linear', 'https://linear.app/'],
];
const PROBES = ['overflow', 'lines', 'truncated', 'occluded', 'contrast', 'lint'];
const widths = opt('widths', '375,1280').split(',').map(Number);
const only = opt('only');
// real sites have their own scales and tokens: lint with defaults, no token list
const cfg = { ...DEFAULTS };

mkdirSync(OUT, { recursive: true });
const browser = await launch();
const summary = [];
for (const [name, url] of SITES) {
  if (only && only !== name) continue;
  for (const w of widths) {
    const rec = { name, url, width: w };
    try {
      const t0 = Date.now();
      const page = await openPage(browser, url, w, 800);
      // let stylesheets, fonts, banners and hydration settle (v2's Linear@375 was captured unstyled)
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      await page.waitForTimeout(1500);
      rec.stylesheets = await page.evaluate(() => document.styleSheets.length);
      rec.loadMs = Date.now() - t0;
      rec.elements = await page.evaluate(() => { window.__lp.tagIds(); return document.querySelectorAll('*').length; });
      rec.perProbe = {};
      const all = [];
      for (const p of PROBES) {
        const t = Date.now();
        const raw = (await probe(page, cfg, [p], { raw: true })).filter((f) => !f.ok);
        const fs = group(raw);
        rec.perProbe[p] = { raw: raw.length, n: fs.length, ms: Date.now() - t };
        all.push(...fs.map((f) => ({ ...f, vw: w })));
      }
      rec.fails = all.length;
      rec.jsonBytes = JSON.stringify(all).length;
      writeFileSync(join(OUT, `${name}-${w}.json`), JSON.stringify(all, null, 1));
      // per-finding crop (same page load as the measurement) for triage
      if (args.includes('--crops')) {
        mkdirSync(join(OUT, 'crops'), { recursive: true });
        let k = 0;
        for (const f of all) {
          f.crop = `crops/${name}-${w}-${++k}.png`;
          const lbl = (f.probe === 'lint' ? 'lint:' + f.rule : f.probe) + (f.count > 1 ? ` (1 of ${f.count})` : '');
          try {
            const box = await page.evaluate(([id, l]) => {
              const el = document.querySelector(`[data-lp="${id}"]`);
              if (!el) return null;
              el.scrollIntoView({ block: 'center', inline: 'nearest' });
              window.__lp.mark([id], { [id]: l });
              const r = el.getBoundingClientRect();
              return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
            }, [f.id, lbl]);
            const vp = page.viewportSize();
            const pad = 40;
            const clip = box && f.sel !== 'html'
              ? { x: Math.max(0, box.x - pad), y: Math.max(0, box.y - pad - 14), width: Math.min(Math.max(box.w + 2 * pad, 200), vp.width), height: Math.min(Math.max(box.h + 2 * pad + 14, 80), 600) }
              : null;
            await page.screenshot({ path: join(OUT, f.crop), clip: clip || undefined, fullPage: !!clip });
            await page.evaluate(() => window.__lp.unmark());
          } catch (e) { f.crop = null; f.cropError = String(e.message).split('\n')[0]; }
        }
        await page.evaluate(() => scrollTo(0, 0));
        writeFileSync(join(OUT, `${name}-${w}.json`), JSON.stringify(all, null, 1));
      }
      // Set-of-Mark screenshot of the first viewport with every failing node labelled by probe
      const labels = {};
      for (const f of all) if (f.id != null) labels[f.id] = labels[f.id] ? labels[f.id] : (f.probe === 'lint' ? 'lint:' + f.rule : f.probe) + ':' + f.id;
      await page.evaluate(([ids, l]) => window.__lp.mark(ids, l), [Object.keys(labels).map(Number), labels]);
      await page.screenshot({ path: join(OUT, `${name}-${w}.png`) });
      await page.context().close();
    } catch (e) {
      rec.error = String(e.message).split('\n')[0];
    }
    summary.push(rec);
    console.error(`${name} @${w}: ${rec.error || `${rec.fails} fails, ${rec.elements} els, load ${rec.loadMs}ms, ` + Object.entries(rec.perProbe).map(([k, v]) => `${k}=${v.raw}->${v.n}(${v.ms}ms)`).join(' ')}`);
  }
}
await browser.close();
writeFileSync(join(OUT, only ? `summary-${only}.json` : 'summary.json'), JSON.stringify({ date: new Date().toISOString().slice(0, 10), widths, summary }, null, 2));
