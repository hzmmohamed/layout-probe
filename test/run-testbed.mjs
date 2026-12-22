// Runs layout-probe over the testbed and scores it against testbed/answers.json.
// Bug pages: matrix of widths with original content. Controls: full fixture matrix.
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, openPage, runMatrix, loadConfig, toUrl } from '../src/core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TB = join(ROOT, 'testbed');
const answers = JSON.parse(readFileSync(join(TB, 'answers.json'), 'utf8'));
const browser = await launch();
let ok = true;
const rows = [];
for (const [file, spec] of Object.entries(answers.files)) {
  const path = join(TB, file), url = toUrl(path), cfg = loadConfig(null, path);
  const t = Date.now();
  const fails = await runMatrix(browser, url, cfg, { fixtures: spec.control ? undefined : ['original'] });
  const ms = Date.now() - t;
  const page = await openPage(browser, url, 1280, 800);
  const idsByBug = {};
  for (const b of spec.bugs) idsByBug[b.id] = new Set(await page.evaluate((s) => { window.__lp.tagIds(); return s.flatMap((x) => window.__lp.idsFor(x)); }, b.selectors));
  await page.context().close();
  const matched = new Set();
  const found = spec.bugs.map((b) => {
    const hits = fails.filter((f) => f.probe === b.probe && (!b.rule || f.rule === b.rule) && (f.ids || [f.id]).some((i) => idsByBug[b.id].has(i)) && (!b.widths || f.vw.some((w) => b.widths.includes(w))));
    hits.forEach((h) => matched.add(h));
    return { ...b, found: hits.length > 0 };
  });
  const extra = fails.filter((f) => !matched.has(f));
  for (const b of found) {
    rows.push([file, b.id, b.found ? 'FOUND' : 'MISSED', b.compositing ? 'compositing' : '']);
    if (!b.found && !b.compositing) ok = false;
  }
  if (spec.control) rows.push([file, '(control)', extra.length ? `${extra.length} FALSE ALARM(S)` : 'clean', '']);
  else if (extra.length) rows.push([file, '(extra)', `${extra.length} unexpected`, '']);
  if (extra.length) { ok = ok && !spec.control; for (const e of extra) console.error('  extra:', file, JSON.stringify(e).slice(0, 200)); }
  rows.at(-1).push(`${ms}ms`);
}
await browser.close();
const w = [0, 1, 2, 3].map((i) => Math.max(...rows.map((r) => String(r[i] ?? '').length)));
for (const r of rows) console.log(r.map((c, i) => String(c ?? '').padEnd(w[i] ?? 0)).join('  '));
console.log(ok ? '\nPASS: every non-compositing planted bug found, controls clean' : '\nFAIL');
process.exit(ok ? 0 : 1);
