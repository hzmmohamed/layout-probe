// Pixel fallback for contrast when the background is composited (gradient,
// image, opacity, blend mode, filter). Two cropped screenshots of the text's
// rectangle: with the text, and with the text made transparent. Pixels that
// change are glyph pixels; the "without" shot gives the background under them.
import { decodePng } from './png.mjs';

const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
const ratio = (a, b) => { const [x, y] = a > b ? [a, b] : [b, a]; return (x + 0.05) / (y + 0.05); };
const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

export async function pixelContrast(page, item) {
  const rect = await page.evaluate((id) => window.__lp.rectOf(id), item.id);
  const clip = { x: Math.max(0, Math.floor(rect.x)), y: Math.max(0, Math.floor(rect.y)), width: Math.max(1, Math.ceil(rect.w)), height: Math.max(1, Math.ceil(rect.h)) };
  const withText = decodePng(await page.screenshot({ clip, animations: 'disabled', caret: 'hide' }));
  const style = await page.addStyleTag({ content: `[data-lp="${item.id}"], [data-lp="${item.id}"] * { color: transparent !important; text-shadow: none !important; -webkit-text-fill-color: transparent !important; }` });
  const bgShot = decodePng(await page.screenshot({ clip, animations: 'disabled', caret: 'hide' }));
  await style.evaluate((s) => s.remove());
  await page.evaluate(() => scrollTo(0, 0));

  const n = withText.w * withText.h, diffs = [];
  for (let i = 0; i < n; i++) {
    const o = i * 4, a = withText.data, b = bgShot.data;
    const d = Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2]);
    if (d > 24) diffs.push([d, o]);
  }
  if (diffs.length < 4) return { ...item, pixelBased: true, msg: 'no glyph pixels found in crop', ok: true };
  diffs.sort((p, q) => q[0] - p[0]);
  // glyph core = the most-changed pixels; their colour is the rendered text colour
  const core = diffs.slice(0, Math.max(4, Math.floor(diffs.length * 0.2)));
  const med = [0, 1, 2].map((k) => { const v = core.map(([, o]) => withText.data[o + k]).sort((x, y) => x - y); return v[v.length >> 1]; });
  const fgL = lum(...med);
  const rs = diffs.map(([, o]) => ratio(fgL, lum(bgShot.data[o], bgShot.data[o + 1], bgShot.data[o + 2]))).sort((x, y) => x - y);
  const p10 = rs[Math.floor(rs.length * 0.1)], worst = rs[0];
  const bgL = core.map(([, o]) => lum(bgShot.data[o], bgShot.data[o + 1], bgShot.data[o + 2]));
  const fail = p10 < item.need;
  return { ...item, pixelBased: true, fgRendered: hex(med), ratio: Math.round(p10 * 100) / 100, worst: Math.round(worst * 100) / 100,
    bgLumRange: [Math.min(...bgL), Math.max(...bgL)].map((v) => Math.round(v * 1000) / 1000),
    ok: fail ? undefined : true, msg: fail ? `contrast ~${p10.toFixed(2)} < ${item.need} (pixel-based: ${item.reasons.join(', ')})` : undefined };
}
