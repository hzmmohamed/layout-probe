#!/usr/bin/env node
// layout-probe: query rendered geometry + computed styles instead of reading pixels.
// Prints JSON only when something fails (exit 1). Silent + exit 0 when clean.
import { writeFileSync } from 'node:fs';
import { launch, openPage, probe, runMatrix, loadConfig, toUrl, merge, ALL_PROBES, WIDTHS, FIXTURES } from '../src/core.mjs';

const USAGE = `layout-probe <command> <page> [options]

commands
  check  <page>   run probes at one viewport
  matrix <page>   widths x content fixtures; reports only failures
  shot   <page>   cropped screenshot with Set-of-Mark node-id labels

page   file path or URL

options
  --selector CSS     scope probes to matches (and their descendants); default body
  --probes a,b       ${ALL_PROBES.join(',')} (default: all)
  --width N          viewport width for check/shot (default 1280); repeatable via comma
  --height N         viewport height (default 800)
  --widths a,b       matrix widths (default ${WIDTHS.join(',')})
  --fixtures a,b     matrix fixtures: original,${Object.keys(FIXTURES).join(',')} (default all)
  --slot CSS         elements whose text fixtures replace (default [data-slot])
  --max-lines N      lines probe threshold (default 2)
  --config FILE      JSON config (spacingScale, colorTokens, maxFontSizes, ...);
                     default: nearest layout-probe.config.json above the page
  --all              also print passing measurements (verbose)
  shot: --out FILE (required) --ids 3,7 | --selector CSS  --no-som  --pad N
exit: 0 clean, 1 failures printed, 2 usage/runtime error`;

function parse(argv) {
  const a = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (t.startsWith('--')) {
      const k = t.slice(2);
      if (['all', 'no-som', 'help'].includes(k)) a[k] = true;
      else a[k] = argv[++i];
    } else a._.push(t);
  }
  return a;
}

async function main() {
  const a = parse(process.argv.slice(2));
  const [cmd, target] = a._;
  if (a.help || !cmd || !target) { console.error(USAGE); process.exit(cmd ? 2 : 0); }
  const cfg = loadConfig(a.config, /^[a-z]+:\/\//i.test(target) ? null : target);
  if (a['max-lines']) cfg.maxLines = +a['max-lines'];
  if (a.slot) cfg.slot = a.slot;
  if (a.height) cfg.height = +a.height;
  const probes = a.probes ? a.probes.split(',') : ALL_PROBES;
  const bad = probes.filter((p) => !ALL_PROBES.includes(p));
  if (bad.length) { console.error(`unknown probe(s): ${bad}`); process.exit(2); }
  const url = toUrl(target);
  const browser = await launch();
  try {
    let fails;
    if (cmd === 'check') {
      const widths = (a.width || '1280').split(',').map(Number);
      fails = [];
      for (const w of widths) {
        const page = await openPage(browser, url, w, cfg.height);
        for (const f of await probe(page, cfg, probes, { selector: a.selector, all: a.all })) fails.push({ ...f, vw: w });
        await page.context().close();
      }
      fails = merge(fails);
    } else if (cmd === 'matrix') {
      fails = await runMatrix(browser, url, cfg, {
        widths: a.widths ? a.widths.split(',').map(Number) : WIDTHS,
        fixtures: a.fixtures ? a.fixtures.split(',') : ['original', ...Object.keys(FIXTURES)],
        probes, selector: a.selector, all: a.all,
      });
    } else if (cmd === 'shot') {
      if (!a.out) { console.error('shot needs --out FILE'); process.exit(2); }
      const page = await openPage(browser, url, +(a.width || 1280), cfg.height);
      if (a.fixture) await page.evaluate(([s, t]) => window.__lp.applyFixture(s, t), [cfg.slot, FIXTURES[a.fixture]]);
      const ids = a.ids ? a.ids.split(',').map(Number)
        : a.selector ? await page.evaluate((s) => { window.__lp.tagIds(); return [...document.querySelectorAll(s)].map((e) => +e.dataset.lp); }, a.selector)
        : await page.evaluate(() => window.__lp.defaultMarks());
      await page.evaluate(() => window.__lp.tagIds());
      const boxes = a['no-som'] ? await page.evaluate((ids) => { const b = window.__lp.mark(ids); window.__lp.unmark(); return b; }, ids)
        : await page.evaluate((ids) => window.__lp.mark(ids), ids);
      const pad = +(a.pad ?? 16);
      let clip;
      if ((a.ids || a.selector) && boxes.length) {
        const x0 = Math.max(0, Math.min(...boxes.map((b) => b.x)) - pad), y0 = Math.max(0, Math.min(...boxes.map((b) => b.y)) - pad - 14);
        const x1 = Math.max(...boxes.map((b) => b.x + b.w)) + pad, y1 = Math.max(...boxes.map((b) => b.y + b.h)) + pad;
        clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      }
      writeFileSync(a.out, await page.screenshot({ clip, fullPage: true }));
      const legend = await page.evaluate((ids) => ids.map((id) => [id, window.__lp.selOf(id)]), ids);
      console.log(JSON.stringify({ out: a.out, marks: a['no-som'] ? undefined : Object.fromEntries(legend) }));
      await page.context().close();
      return 0;
    } else { console.error(USAGE); return 2; }
    if (!fails.length) return 0;
    const failing = a.all ? fails : fails.filter((f) => !f.ok);
    process.stdout.write(JSON.stringify(failing, null, 0).replace(/\},\{/g, '},\n{') + '\n');
    return failing.some((f) => !f.ok) ? 1 : 0;
  } finally {
    await browser.close();
  }
}

main().then((c) => process.exit(c ?? 0), (e) => { console.error(e.stack || String(e)); process.exit(2); });
