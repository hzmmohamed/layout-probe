#!/usr/bin/env node
// Renders every testbed page at 375px with layout-probe's failures drawn on it
// (Set-of-Mark boxes labelled with the probe), and writes docs/TESTBED.md.
//   node docs/build-gallery.mjs
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, openPage, probe, loadConfig, toUrl, ALL_PROBES } from '../src/core.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'docs/img/testbed');
mkdirSync(OUT, { recursive: true });
const answers = JSON.parse(readFileSync(join(ROOT, 'testbed/answers.json'), 'utf8'));
const W = 375;

// screenshot-only detection rate per bug across all finished A runs
const RES = join(ROOT, 'experiment/results/matrix');
const gradings = (prefix) => readdirSync(RES).filter((d) => d.startsWith(prefix))
  .flatMap((d) => readdirSync(join(RES, d)).map((r) => JSON.parse(readFileSync(join(RES, d, r, 'grading.json'), 'utf8'))));
const aRuns = gradings('without_skill').filter((g) => !g.run.findingsError);
const bRuns = gradings('with_skill');
const bPerfect = bRuns.filter((g) => g.summary.failed === 0).length;
const nModels = readdirSync(RES).filter((d) => d.startsWith('without_skill')).length;
const aRate = (id) => `${aRuns.filter((g) => g.expectations.find((e) => e.text.includes(`: ${id} `))?.passed).length}/${aRuns.length}`;
const aFalse = (file) => aRuns.filter((g) => g.false_alarm_list.some((f) => f.file === file)).length;

const label = (f) => (f.probe === 'lint' ? `lint:${f.rule}` : f.probe);
const browser = await launch();
const rows = [];
for (const [file, spec] of Object.entries(answers.files)) {
  const path = join(ROOT, 'testbed', file);
  const cfg = loadConfig(null, path);
  const page = await openPage(browser, toUrl(path), W, 640);
  // probe once, before drawing marks (the overlay would leak into pixel contrast)
  const pageFails = (await probe(page, cfg, ALL_PROBES)).filter((f) => !f.ok);
  const fails = pageFails.filter((f) => f.id != null && f.sel !== 'html');
  const labels = {};
  for (const f of fails) if (!(labels[f.id] || '').split(' + ').includes(label(f))) labels[f.id] = labels[f.id] ? `${labels[f.id]} + ${label(f)}` : label(f);
  await page.evaluate(([ids, l]) => { window.__lp.tagIds(); window.__lp.mark(ids, l); }, [Object.keys(labels).map(Number), labels]);
  const h = await page.evaluate(() => Math.ceil(Math.min(420, 16 + Math.max(...[...document.body.children].filter((e) => !e.hasAttribute('data-lp-overlay')).map((e) => e.getBoundingClientRect().bottom)))));
  const img = file.replace('.html', '.png');
  await page.screenshot({ path: join(OUT, img), clip: { x: 0, y: 0, width: W, height: h } });
  await page.context().close();
  const said = [...new Map(pageFails.map((f) => [`${label(f)} ${f.sel}`, f])).values()]
    .map((f) => `\`${label(f)}\` ${f.msg}${f.pixelBased ? ' *(pixel-based)*' : ''}`).join('<br>');
  rows.push({ file, spec, img, said });
  console.error(file, Object.values(labels).join(', ') || 'clean');
}
await browser.close();

let md = `# Testbed gallery

Every page rendered at **${W}px**. Pink boxes are what \`layout-probe check\` flags at
that width, labelled with the probe. The last column is how many of the
${aRuns.length} finished screenshot-only agent runs (${nModels} models, setup A) reported
the planted bug. ${bPerfect} of ${bRuns.length} probe-skill runs reported every bug.

Regenerate with \`node docs/build-gallery.mjs\` (inside \`nix develop\`).

| page | planted bug | rendered at ${W}px, probe failures marked | what the probe printed | screenshot-only runs that found it |
|---|---|---|---|---|
`;
for (const { file, spec, img, said } of rows) {
  const bug = spec.control ? '**clean control**' : spec.bugs.map((b) => `**${b.category}**: ${b.description}`).join('<br>');
  const rate = spec.control ? `${aFalse(file)}/${aRuns.length} raised a false alarm here` : spec.bugs.map((b) => aRate(b.id)).join(', ');
  md += `| \`${file}\` | ${bug} | <img src="img/testbed/${img}" width="280"> | ${said || '*(nothing: exit 0)*'} | ${rate} |\n`;
}
writeFileSync(join(ROOT, 'docs/TESTBED.md'), md);
console.error('wrote docs/TESTBED.md');
