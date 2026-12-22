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
  const vp = page.viewportSize();
  const x0 = Math.max(0, Math.floor(rect.x)), y0 = Math.max(0, Math.floor(rect.y));
  const x1 = Math.min(vp.width, Math.ceil(rect.x + rect.w)), y1 = Math.min(vp.height, Math.ceil(rect.y + rect.h));
  if (x1 - x0 < 2 || y1 - y0 < 2) return { ...item, pixelBased: true, ok: true, msg: 'text box not on screen; not measured' };
  const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  const withText = decodePng(await page.screenshot({ clip, animations: 'disabled', caret: 'hide' }));
  // hide ALL text for the background shot: pages that stack a second copy of the text
  // (blend/gradient tricks) would otherwise leave glyphs in the "background"
  const style = await page.addStyleTag({ content: `*, *::before, *::after { color: transparent !important; text-shadow: none !important; -webkit-text-fill-color: transparent !important; caret-color: transparent !important; }` });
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
  // Foreground: the CSS colour is exact unless opacity/blend/filter change how text paints.
  // (Rendered glyph pixels of thin small text never reach full colour and read too light.)
  const altersText = item.reasons.some((r) => ['opacity', 'blend-mode', 'filter'].includes(r));
  const css = item.fg && /^#[0-9a-f]{6}$/i.test(item.fg) ? [1, 3, 5].map((i) => parseInt(item.fg.slice(i, i + 2), 16)) : null;
  const fgL = !altersText && css ? lum(...css) : lum(...med);
  // Background: the page under EVERY glyph pixel, worst 10%. (Choosing pixels by how much
  // they changed would favour the spots where text and background differ most.)
  const fa = item.fgAlpha ?? 1;
  const fgAt = (o) => {
    if (altersText || !css) return fgL;
    if (fa >= 1) return fgL;
    const b = bgShot.data; // translucent text colour: composite over the background under this pixel
    return lum(...css.map((c, k) => c * fa + b[o + k] * (1 - fa)));
  };
  const rs = diffs.map(([, o]) => ratio(fgAt(o), lum(bgShot.data[o], bgShot.data[o + 1], bgShot.data[o + 2]))).sort((x, y) => x - y);
  const p10 = rs[Math.floor(rs.length * 0.1)], worst = rs[0];
  const bgL = core.map(([, o]) => lum(bgShot.data[o], bgShot.data[o + 1], bgShot.data[o + 2]));
  const fail = p10 < item.need;
  return { ...item, pixelBased: true, fgFrom: !altersText && css ? 'css' : 'pixels', fgRendered: hex(med), ratio: Math.round(p10 * 100) / 100, worst: Math.round(worst * 100) / 100,
    bgLumRange: [Math.min(...bgL), Math.max(...bgL)].map((v) => Math.round(v * 1000) / 1000),
    ok: fail ? undefined : true, msg: fail ? `contrast ~${p10.toFixed(2)} < ${item.need} (pixel-based: ${item.reasons.join(', ')})` : undefined };
}
