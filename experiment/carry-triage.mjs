#!/usr/bin/env node
// Carry triage verdicts from one real-world run to the next for findings that are
// the same (site, width, probe, selector, normalised message / colours). Writes
// <to>/triage/<file>.json with carried verdicts and lists what still needs eyes.
//   node experiment/carry-triage.mjs v2 v3
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const RW = join(dirname(fileURLToPath(import.meta.url)), 'realworld');
const [from, to] = process.argv.slice(2);
const fillOnly = process.argv.includes('--fill-only'); // keep verdicts already in <to>/triage
const key = (f) => JSON.stringify([f.probe, f.sel, f.probe === 'contrast' ? [f.fg, f.bg ?? null, !!f.pixelBased] : (f.msg || '').replace(/[\d.]+/g, '#')]);
mkdirSync(join(RW, to, 'triage'), { recursive: true });
let carried = 0, todo = 0;
for (const f of readdirSync(join(RW, to)).filter((f) => /-\d+\.json$/.test(f))) {
  const cur = JSON.parse(readFileSync(join(RW, to, f), 'utf8'));
  const prevF = join(RW, from, f), prevT = join(RW, from, 'triage', f);
  const prev = existsSync(prevF) && existsSync(prevT) ? JSON.parse(readFileSync(prevF, 'utf8')) : [];
  const prevV = existsSync(prevT) ? JSON.parse(readFileSync(prevT, 'utf8')) : [];
  const map = new Map(prev.map((p, i) => [key(p), prevV[i]]));
  const existing = fillOnly && existsSync(join(RW, to, 'triage', f)) ? JSON.parse(readFileSync(join(RW, to, 'triage', f), 'utf8')) : [];
  const out = cur.map((c, i) => {
    if (existing[i] && existing[i].verdict) return existing[i];
    const v = map.get(key(c));
    // never carry verdicts from a capture the triage said was broken
    if (v && v.cause !== 'css-not-loaded') { carried++; return { ...v, crop: c.crop, carried: from }; }
    todo++; return { crop: c.crop, probe: c.probe, sel: c.sel, verdict: null };
  });
  writeFileSync(join(RW, to, 'triage', f), JSON.stringify(out, null, 1));
}
console.log(`carried ${carried}, need triage ${todo}`);
