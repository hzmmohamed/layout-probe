#!/usr/bin/env node
// Setup A's only page tool: a plain screenshot (no probes, no marks).
import { writeFileSync } from 'node:fs';
import { launch, toUrl } from '../../src/core.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const page = args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));
if (!page || args.includes('--help')) {
  console.log('screenshot <page.html> --out FILE.png [--width 1280] [--height 800] [--full]\nThen view the PNG with the Read tool.');
  process.exit(page ? 0 : 2);
}
const b = await launch();
const ctx = await b.newContext({ viewport: { width: +opt('width', 1280), height: +opt('height', 800) }, deviceScaleFactor: 1 });
const p = await ctx.newPage();
await p.goto(toUrl(page), { waitUntil: 'load' });
writeFileSync(opt('out', 'shot.png'), await p.screenshot({ fullPage: args.includes('--full') }));
await b.close();
console.log(opt('out', 'shot.png'));
