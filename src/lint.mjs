// Design lint from one CDP DOMSnapshot.captureSnapshot call: layout bounds and
// computed styles for every node arrive in a single flat payload, which is
// simpler (and one round trip) compared with walking the DOM from page JS.
const STYLES = ['display', 'position', 'font-size', 'color', 'background-color', 'border-top-color', 'border-top-width', 'border-top-style', 'visibility', 'float', 'transform', 'justify-content', 'flex-direction'];

function toHex(s) {
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (!m) return null;
  const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
  const a = p.length > 3 ? p[3] : 1;
  if (a === 0) return null;
  const h = '#' + p.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  return a < 1 ? h + Math.round(a * 255).toString(16).padStart(2, '0') : h;
}
const normToken = (t) => {
  t = t.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(t)) t = '#' + [...t.slice(1)].map((c) => c + c).join('');
  return t;
};

export async function snapshot(page) {
  const cdp = await page.context().newCDPSession(page);
  const snap = await cdp.send('DOMSnapshot.captureSnapshot', { computedStyles: STYLES, includePaintOrder: true });
  await cdp.detach();
  const S = snap.strings, d = snap.documents[0], N = d.nodes, L = d.layout;
  const str = (i) => (i < 0 ? '' : S[i]);
  const nodes = N.parentIndex.map((p, i) => {
    const attrs = {};
    const a = N.attributes[i] || [];
    for (let k = 0; k < a.length; k += 2) attrs[str(a[k])] = str(a[k + 1]);
    return { i, parent: p, type: N.nodeType[i], name: str(N.nodeName[i]).toLowerCase(), value: str(N.nodeValue[i]), lp: attrs['data-lp'] ? +attrs['data-lp'] : null, attrs, kids: [] };
  });
  for (const n of nodes) if (n.parent >= 0) nodes[n.parent].kids.push(n);
  L.nodeIndex.forEach((ni, li) => {
    const n = nodes[ni];
    if (n.box) return; // first layout object wins
    const [x, y, w, h] = L.bounds[li];
    n.box = { x, y, w, h };
    n.paint = L.paintOrders ? L.paintOrders[li] : undefined;
    n.style = Object.fromEntries(STYLES.map((k, j) => [k, str(L.styles[li][j])]));
  });
  return nodes;
}

export function lint(nodes, scopeIds, cfg) {
  const scope = new Set(scopeIds);
  const inScope = (n) => n.lp != null && scope.has(n.lp);
  const out = [];
  const els = nodes.filter((n) => n.type === 1 && n.box && inScope(n) && n.style.visibility === 'visible' && !('data-lp-overlay' in n.attrs));
  const sel = (n) => cfg.selOf(n.lp);
  const tol = cfg.alignTolerance; // house rules: each lint rule runs only when configured
  const scale = cfg.spacingScale;

  // 1. distinct font sizes (text nodes only)
  const sizes = new Map();
  for (const n of nodes) {
    if (n.type !== 3 || !n.box || !n.value.trim()) continue;
    const p = nodes[n.parent];
    if (!p || !inScope(p)) continue;
    const fs = n.style['font-size'];
    if (!sizes.has(fs)) sizes.set(fs, p.lp);
  }
  if (cfg.maxFontSizes && sizes.size > cfg.maxFontSizes) out.push({ probe: 'lint', rule: 'font-sizes', count: sizes.size, max: cfg.maxFontSizes, sizes: [...sizes.keys()], msg: `${sizes.size} distinct font sizes (max ${cfg.maxFontSizes})` });

  // 2. colours not in the token list
  if (cfg.colorTokens && cfg.colorTokens.length) {
    const tokens = new Set(cfg.colorTokens.map(normToken));
    const bad = new Map();
    for (const n of els) {
      const hasText = n.kids.some((k) => k.type === 3 && k.value.trim());
      const cands = [];
      if (hasText) cands.push(['color', n.style.color]);
      cands.push(['background-color', n.style['background-color']]);
      if (parseFloat(n.style['border-top-width']) > 0 && n.style['border-top-style'] !== 'none') cands.push(['border-color', n.style['border-top-color']]);
      for (const [prop, v] of cands) {
        const h = toHex(v);
        if (!h || tokens.has(h)) continue;
        if (!bad.has(h)) bad.set(h, { probe: 'lint', rule: 'color-token', color: h, prop, ids: [], msg: `${prop} ${h} is not a design token` });
        const b = bad.get(h); if (b.ids.length < 5) b.ids.push(n.lp);
      }
    }
    for (const b of bad.values()) { b.id = b.ids[0]; b.sel = sel(nodes.find((n) => n.lp === b.id)); out.push(b); }
  }

  // 3/4. per-parent: gaps on the spacing scale, near-miss left edges
  const flowKid = (k) => k.type === 1 && k.box && k.box.w > 0 && k.box.h > 0 && k.style.visibility === 'visible' && !['absolute', 'fixed'].includes(k.style.position)
    && k.style.display !== 'none' && k.style.display !== 'contents' && k.style.display !== 'inline' && k.style.float === 'none' && !('data-lp-overlay' in k.attrs);
  for (const p of els) {
    if (p.kids.some((k) => k.type === 3 && k.value.trim())) continue; // mixed inline content
    if (p.style.display === 'inline') continue;
    const kids = p.kids.filter(flowKid);
    if (kids.length < 2) continue;
    // group into rows by vertical overlap
    const rows = [];
    for (const k of [...kids].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
      const row = rows.find((r) => k.box.y < r.bottom - 0.5 && k.box.y + k.box.h > r.top + 0.5);
      if (row) { row.items.push(k); row.top = Math.min(row.top, k.box.y); row.bottom = Math.max(row.bottom, k.box.y + k.box.h); }
      else rows.push({ items: [k], top: k.box.y, bottom: k.box.y + k.box.h });
    }
    const gapsFound = [];
    rows.sort((a, b) => a.top - b.top);
    // distributed space (space-between/around/evenly) is not a spacing choice
    const distributed = /space-(between|around|evenly)/.test(p.style['justify-content']);
    for (const r of rows) {
      if (distributed && r.items.length > 1) continue;
      r.items.sort((a, b) => a.box.x - b.box.x);
      for (let i = 1; i < r.items.length; i++) gapsFound.push(['x', r.items[i - 1], r.items[i], r.items[i].box.x - (r.items[i - 1].box.x + r.items[i - 1].box.w)]);
    }
    for (let i = 1; i < rows.length; i++) gapsFound.push(['y', rows[i - 1].items[0], rows[i].items[0], rows[i].top - rows[i - 1].bottom]);
    if (scale && scale.length) {
      for (const [axis, a, b, g] of gapsFound) {
        if (g <= 0.5) continue;
        if (scale.some((s) => Math.abs(s - g) <= 0.5)) continue;
        out.push({ probe: 'lint', rule: 'gap', id: p.lp, sel: sel(p), axis, gap: Math.round(g * 10) / 10, between: [a.lp, b.lp], msg: `${Math.round(g * 10) / 10}px gap is not on the spacing scale` });
      }
    }
    // near-miss left edges in a vertical stack (rows with one item each)
    const stack = rows.filter((r) => r.items.length === 1).map((r) => r.items[0]);
    if (tol && stack.length >= 2) {
      // the most common left edge is the intended one; blame the near-misses
      const count = new Map();
      for (const k of stack) { const x = Math.round(k.box.x * 2) / 2; count.set(x, (count.get(x) || 0) + 1); }
      const ref = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
      const refEl = stack.find((k) => Math.round(k.box.x * 2) / 2 === ref);
      for (const k of stack) {
        const dl = k.box.x - refEl.box.x, dc = Math.abs(k.box.x + k.box.w / 2 - (refEl.box.x + refEl.box.w / 2));
        if (Math.abs(dl) > 0.5 && Math.abs(dl) <= tol && dc > 0.5) {
          out.push({ probe: 'lint', rule: 'align', id: k.lp, sel: sel(k), with: refEl.lp, off: Math.round(dl * 10) / 10, msg: `left edge is ${Math.round(Math.abs(dl) * 10) / 10}px off its siblings'` });
        }
      }
    }
  }
  // de-dup alignment reports: one per offending element
  const seen = new Set();
  // one record per offending element (align) and per container + gap value (gap)
  return out.filter((f) => {
    const k = f.rule === 'align' ? `a${f.id}` : f.rule === 'gap' ? `g${f.id}:${f.axis}:${f.gap}` : null;
    if (!k) return true;
    if (seen.has(k)) return false;
    seen.add(k); return true;
  });
}
