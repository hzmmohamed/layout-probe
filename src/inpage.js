// Runs inside the page. Defines window.__lp with the DOM-geometry probes.
// Everything here reads the rendered DOM: getBoundingClientRect, Range rects,
// computed styles, elementsFromPoint. No pixels.
(() => {
  if (window.__lp) return;
  const r1 = (n) => Math.round(n * 10) / 10;

  function tagIds() {
    let i = 0;
    for (const el of document.querySelectorAll('*')) if (!el.hasAttribute('data-lp')) el.setAttribute('data-lp', String(++i));
  }
  const idOf = (el) => +el.getAttribute('data-lp');

  function selOf(el) {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && parts.length < 3; e = e.parentElement) {
      let s = e.tagName.toLowerCase();
      if (e.id) { parts.unshift(s + '#' + e.id); break; }
      const cls = [...e.classList].filter((c) => !c.startsWith('lp-'))[0];
      if (cls) s += '.' + cls;
      else if (e.parentElement && !['html', 'body'].includes(s)) {
        const sib = [...e.parentElement.children].filter((c) => c.tagName === e.tagName);
        if (sib.length > 1) s += `:nth-of-type(${sib.indexOf(e) + 1})`;
      }
      parts.unshift(s);
      if (s === 'body' || s === 'html') break;
    }
    return parts.join(' > ');
  }

  function visible(el) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  // a11y-only text (sr-only / visually-hidden / skip links parked off-screen)
  function hiddenVisually(el) {
    for (let e = el, k = 0; e && e !== document.body && k < 5; e = e.parentElement, k++) {
      const r = e.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return true;
      if (r.right <= 0 || r.bottom <= 0) return true;
      const cs = getComputedStyle(e);
      if (/^rect\(0/.test(cs.clip) || /inset\((50|100)%/.test(cs.clipPath)) return true;
      // icon buttons that keep a text label for screen readers
      if (parseFloat(cs.fontSize) < 2 || parseFloat(cs.textIndent) <= -999) return true;
    }
    const own = getComputedStyle(el);
    if (/rgba\([^)]*,\s*0\)$/.test(own.color) || own.color === 'transparent') return true;
    // closed menus / faded-out layers
    for (let e = el; e; e = e.parentElement) if (parseFloat(getComputedStyle(e).opacity) === 0) return true;
    return false;
  }
  // rotated/skewed/scaled boxes: their layout box is not what is painted
  function warped(el) {
    for (let e = el, k = 0; e && k < 6; e = e.parentElement, k++) {
      const cs = getComputedStyle(e);
      if (cs.rotate !== 'none' || cs.scale !== 'none') return true;
      const m = cs.transform.match(/matrix\(([^)]+)\)/);
      if (m) { const [a, b, c, d] = m[1].split(',').map(parseFloat); if (Math.abs(b) > 1e-3 || Math.abs(c) > 1e-3 || Math.abs(a - 1) > 1e-3 || Math.abs(d - 1) > 1e-3) return true; }
      if (/matrix3d/.test(cs.transform)) return true;
    }
    return false;
  }
  const hasOwnText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const SKIP = new Set(['SCRIPT', 'STYLE', 'HEAD', 'META', 'LINK', 'TITLE', 'NOSCRIPT', 'TEMPLATE', 'svg']);

  function targets(scopeSel) {
    const roots = [...document.querySelectorAll(scopeSel || 'body')];
    const set = new Set();
    for (const r of roots) { set.add(r); for (const d of r.querySelectorAll('*')) set.add(d); }
    return [...set].filter((e) => !SKIP.has(e.tagName) && !e.closest('[data-lp-overlay]'));
  }

  // ---- per-character geometry (Range.getClientRects) ----
  function chars(el, cap = 3000) {
    const out = [];
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    let n;
    while ((n = w.nextNode()) && out.length < cap) {
      const t = n.textContent;
      // step by code point so surrogate pairs / ZWJ pieces don't split mid-unit
      for (let i = 0; i < t.length && out.length < cap;) {
        const cp = t.codePointAt(i);
        const len = cp > 0xffff ? 2 : 1;
        range.setStart(n, i); range.setEnd(n, i + len);
        const rects = range.getClientRects();
        const c = t.slice(i, i + len);
        if (rects.length) {
          const r = rects[0];
          if (!(r.width === 0 && /\s/.test(c))) out.push({ c, l: r.left, r: r.right, t: r.top, b: r.bottom });
        }
        i += len;
      }
    }
    return out;
  }

  function lines(el) {
    const cs = chars(el);
    const ls = [];
    for (const ch of cs) {
      const cur = ls[ls.length - 1];
      const mid = (ch.t + ch.b) / 2;
      if (!cur || mid > cur.b) ls.push({ t: ch.t, b: ch.b, text: ch.c });
      else { cur.text += ch.c; cur.b = Math.max(cur.b, ch.b); }
    }
    return ls.map((l) => l.text.trim());
  }

  // ---- probes ----
  function overflow(ts) {
    const out = [];
    const de = document.documentElement;
    // page-level horizontal scroll is checked on the page as-is: anything causing it is a bug
    if (de.scrollWidth > de.clientWidth + 1) out.push({ probe: 'overflow', id: idOf(de), sel: 'html', axis: 'x', by: de.scrollWidth - de.clientWidth, msg: 'page scrolls horizontally' });
    // element-level overflow is measured on in-flow content only: positioned and
    // transformed decorations (popovers, rotated badges, marquees) overhang on purpose.
    // display:none on abs/fixed and transform:none don't move in-flow layout.
    const deco = [];
    for (const el of ts) {
      const cs = getComputedStyle(el);
      if (cs.position === 'absolute' || cs.position === 'fixed') deco.push([el, 'abs']);
      // positioned pseudo-elements (guide lines, glows) count toward scrollWidth too
      for (const [pe, k] of [['::before', 'pb'], ['::after', 'pa']]) {
        const ps = getComputedStyle(el, pe);
        if (ps.content !== 'none' && ps.content !== 'normal' && (ps.position === 'absolute' || ps.position === 'fixed')) el.setAttribute('data-lp-' + k, '');
      }
    }
    for (const [el, k] of deco) el.setAttribute('data-lp-deco', k);
    const st = document.createElement('style');
    st.setAttribute('data-lp-overlay', '');
    st.textContent = '[data-lp-pb]::before,[data-lp-pa]::after{display:none!important}[data-lp-deco="abs"]{display:none!important}[data-lp-deco="tf"]{transform:none!important;translate:none!important;rotate:none!important;scale:none!important;animation:none!important;transition:none!important}';
    document.head.append(st);
    try { measure(ts, out); } finally {
      st.remove();
      for (const [el] of deco) el.removeAttribute('data-lp-deco');
      for (const el of document.querySelectorAll('[data-lp-pb],[data-lp-pa]')) { el.removeAttribute('data-lp-pb'); el.removeAttribute('data-lp-pa'); }
    }
    return out;
  }
  function measure(ts, out) {
    const de = document.documentElement;
    const MIN = 3; // sub-3px overhangs are rounding and decoration
    const cand = [];
    for (const el of ts) {
      if (el === document.body || el === de || !visible(el) || hiddenVisually(el) || warped(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.display.startsWith('inline') && cs.display !== 'inline-block' && cs.display !== 'inline-flex' && cs.display !== 'inline-grid') continue;
      if (cs.display.startsWith('table-') || cs.display === 'table') continue; // rowspan/colspan boxes don't map to rows
      if (cs.textOverflow === 'ellipsis' || cs.webkitLineClamp !== 'none') continue; // intentional truncation -> truncated probe
      const dx = el.scrollWidth - el.clientWidth, dy = el.scrollHeight - el.clientHeight;
      const sx = ['auto', 'scroll'].includes(cs.overflowX), sy = ['auto', 'scroll'].includes(cs.overflowY);
      const hits = [];
      if (dx >= MIN && !sx && cs.overflowX === 'visible') hits.push(['x', dx, cs.overflowX]);
      // glyph ink poking out of tight line-height is not a layout overflow
      const inkOnly = dy <= parseFloat(cs.fontSize) * 0.4 && ![...el.children].some((k) => k.getBoundingClientRect().bottom > el.getBoundingClientRect().bottom + 1);
      // clipped (hidden/clip) overflow is the author's choice; clipped text is the truncated probe's job
      if (dy >= MIN && !sy && !inkOnly && cs.overflowY === 'visible') hits.push(['y', dy, cs.overflowY]);
      for (const [axis, by, ov] of hits) cand.push({ el, axis, by, clipped: ov !== 'visible' });
    }
    // keep innermost overflowing box per axis (the culprit), drop its overflowing ancestors
    for (const c of cand) {
      if (cand.some((o) => o !== c && o.axis === c.axis && c.el.contains(o.el))) continue;
      const pr = c.el.getBoundingClientRect();
      const kids = [...c.el.children].filter((k) => {
        const kr = k.getBoundingClientRect();
        return c.axis === 'x' ? kr.right > pr.right + 1 || kr.left < pr.left - 1 || kr.width > c.el.clientWidth + 1 : kr.bottom > pr.bottom + 1;
      });
      const kcs = kids.map((k) => getComputedStyle(k));
      // floats hanging out of a non-containing parent: classic float layout, renders fine
      if (kids.length && kcs.every((k) => k.float !== 'none')) continue;
      // grid-row gutters: children pulled out by negative margins on purpose
      if (c.axis === 'x' && kids.length && kcs.every((k) => parseFloat(k.marginLeft) < 0 || parseFloat(k.marginRight) < 0)) {
        const neg = Math.max(...kcs.map((k) => -Math.min(0, parseFloat(k.marginLeft)) - Math.min(0, parseFloat(k.marginRight))));
        if (c.by <= neg + 1) continue;
      }
      if (kids.some((k) => warped(k))) continue;
      // overlays marked non-interactive are decoration by the author's own declaration
      if (kids.length && kcs.every((k) => k.pointerEvents === 'none')) continue;
      const kid = kids[0];
      out.push({ probe: 'overflow', id: idOf(c.el), sel: selOf(c.el), axis: c.axis, by: c.by, clipped: c.clipped,
        culprit: kid ? selOf(kid) : 'text', msg: `content is ${c.by}px wider/taller than its box`.replace('wider/taller', c.axis === 'x' ? 'wider' : 'taller') });
    }
    return out;
  }

  function lineProbe(ts, o) {
    const out = [];
    const titleSel = o.titleSelector;
    for (const el of ts) {
      if (!visible(el)) continue;
      if (!o.explicit && !el.matches(titleSel)) continue;
      if (!el.textContent.trim()) continue;
      const ls = lines(el);
      const fail = ls.length > o.maxLines;
      if (fail || o.all) out.push({ probe: 'lines', id: idOf(el), sel: selOf(el), lines: ls.length, max: o.maxLines, breaks: ls, ok: !fail || undefined, msg: fail ? `wraps to ${ls.length} lines (max ${o.maxLines})` : undefined });
    }
    return out;
  }

  let ellCache = {};
  function ellipsisWidth(cs) {
    const k = cs.font;
    if (ellCache[k] == null) {
      const c = document.createElement('canvas').getContext('2d');
      c.font = cs.font; ellCache[k] = c.measureText('…').width;
    }
    return ellCache[k];
  }
  const RTL_CH = /[֐-ࣿיִ-﷿ﹰ-﻿]/;
  const LTR_CH = /[A-Za-zÀ-ɏЀ-ӿ぀-ヿ一-鿿]/;

  function sideOf(hidden, n) {
    if (!hidden.length) return null;
    const first = hidden[0], last = hidden[hidden.length - 1];
    const startCut = first === 0, endCut = last === n - 1;
    if (startCut && endCut) return hidden.length === n ? 'all' : (hidden.every((v, i) => i === 0 || v === hidden[i - 1] + 1) ? 'all' : 'both');
    if (startCut) return 'start';
    if (endCut) return 'end';
    return 'middle';
  }
  // tail carries the identity: file extension, version, trailing number
  const MEANINGFUL_TAIL = /(\.[a-z0-9]{1,5}|[-_ ]v?\d+)$/i;

  function truncated(ts, o) {
    const out = [];
    for (const el of ts) {
      if (!visible(el) || !hasOwnText(el) && !el.textContent.trim() || hiddenVisually(el)) continue;
      const cs = getComputedStyle(el);
      const text = el.textContent.trim();
      // JS truncation: an ellipsis in the DOM text with the full value in title/aria-label
      const full = el.getAttribute('title') || el.getAttribute('aria-label');
      if (full && /…|\.\.\./.test(text) && full.length > text.length) {
        const [a, b] = text.split(/…|\.\.\./);
        const side = !a ? 'start' : !b ? 'end' : 'middle';
        const f = decide(side, full, el, o, cs);
        if (f || o.all) out.push({ probe: 'truncated', id: idOf(el), sel: selOf(el), kind: 'js', side, visible: text, full, ok: !f || undefined, msg: f || undefined });
        continue;
      }
      const clipsX = cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1;
      const clamp = cs.webkitLineClamp !== 'none' || (cs.overflowY !== 'visible' && el.scrollHeight > el.clientHeight + 1);
      if (!clipsX && !clamp) continue;
      if (['auto', 'scroll'].includes(cs.overflowX) && !clamp) continue; // scrollable, not truncated
      const r = el.getBoundingClientRect();
      const L = r.left + el.clientLeft, R = L + el.clientWidth, B = r.top + el.clientTop + el.clientHeight;
      const ell = cs.textOverflow === 'ellipsis' ? ellipsisWidth(cs) : 0;
      const ch = chars(el);
      if (!ch.length) continue;
      const rtlBox = cs.direction === 'rtl';
      const hid = [];
      ch.forEach((c, i) => {
        let h = c.b > B + 0.5 && clamp;
        if (clipsX) h = h || (rtlBox ? c.l < L + ell - 0.5 : c.r > R - ell + 0.5) || c.r < L - 0.5 || c.l > R + 0.5;
        if (h) hid.push(i);
      });
      if (!hid.length) continue;
      const side = sideOf(hid, ch.length);
      const vis = ch.filter((_, i) => !hid.includes(i)).map((c) => c.c).join('');
      const full2 = ch.map((c) => c.c).join('');
      const f = decide(side, full2, el, o, cs);
      if (f || o.all) out.push({ probe: 'truncated', id: idOf(el), sel: selOf(el), kind: cs.textOverflow === 'ellipsis' ? 'ellipsis' : 'clip', side, visible: vis.slice(0, 60), hidden: ch.filter((_, i) => hid.includes(i)).map((c) => c.c).join('').slice(0, 60), direction: cs.direction, ok: !f || undefined, msg: f || undefined });
    }
    return out;
  }
  function decide(side, full, el, o, cs) {
    const rtlText = RTL_CH.test(full) && !LTR_CH.test(full.replace(/[^\p{L}]/gu, '').slice(0, 1));
    if (side === 'all') return 'text is entirely hidden';
    if (side === 'start' || side === 'both') {
      if (o.allowStartTruncation && el.matches(o.allowStartTruncation)) return null;
      return rtlText && cs.direction !== 'rtl'
        ? 'beginning of RTL text is cut: box is direction:ltr (missing dir="rtl"/"auto")'
        : 'beginning of text is cut';
    }
    if (side === 'end' && MEANINGFUL_TAIL.test(full.trim())) return `end is cut but the tail is meaningful ("${full.trim().match(MEANINGFUL_TAIL)[0]}"); truncate in the middle or start`;
    return null;
  }

  function occluded(ts, o) {
    const out = [];
    const vw = innerWidth, vh = innerHeight;
    const pick = ts.filter((el) => visible(el) && !hiddenVisually(el) && (hasOwnText(el) || el.matches('a,button,input,select,textarea,img,[role=button]')));
    for (const el of pick) {
      const r = el.getBoundingClientRect();
      const x0 = Math.max(r.left, 0), x1 = Math.min(r.right, vw), y0 = Math.max(r.top, 0), y1 = Math.min(r.bottom, vh);
      if (x1 - x0 < 1 || y1 - y0 < 1) continue;
      let n = 0, cov = 0; const by = new Map();
      // text: sample at glyph centres (a paragraph wrapping around a float is not covered);
      // controls/images: a 7x3 grid over the box
      let pts = [];
      if (hasOwnText(el)) {
        const ch = chars(el, 600).filter((c) => c.r > 0 && c.l < vw && c.b > 0 && c.t < vh);
        const step = Math.max(1, Math.floor(ch.length / 21));
        for (let i = 0; i < ch.length; i += step) pts.push([(ch[i].l + ch[i].r) / 2, (ch[i].t + ch[i].b) / 2]);
      }
      if (!pts.length) for (let i = 0; i < 7; i++) for (let j = 0; j < 3; j++) pts.push([x0 + (x1 - x0) * (i + 0.5) / 7, y0 + (y1 - y0) * (j + 0.5) / 3]);
      const txt = el.textContent.trim();
      for (const [x, y] of pts) {
        const stack = document.elementsFromPoint(x, y).filter((e) => !e.closest('[data-lp-overlay]'));
        if (!stack.includes(el)) continue; // clipped away at this point, not occluded
        n++;
        const top = stack[0];
        if (top === el || el.contains(top) || top.contains(el)) continue;
        // neighbouring inline runs touching (italic overhang, kerning, code tokens) are not occlusion
        const ts2 = getComputedStyle(top);
        if (ts2.position === 'static' && ts2.display.startsWith('inline') && top.parentElement && top.parentElement.contains(el)) continue;
        // a second copy of the same text stacked on top (blend/gradient tricks) is not occlusion
        if (txt && top.textContent.trim() === txt) continue;
        if (parseFloat(ts2.opacity) === 0) continue;
        cov++;
        let c = top;
        for (let p = top; p && p !== document.body; p = p.parentElement) if (['fixed', 'sticky', 'absolute'].includes(getComputedStyle(p).position)) { c = p; break; }
        by.set(c, (by.get(c) || 0) + 1);
      }
      if (!n) continue;
      const frac = cov / n;
      if (frac >= o.occludedMin) {
        out.push({ probe: 'occluded', id: idOf(el), sel: selOf(el), fraction: r1(frac),
          by: [...by].map(([e, k]) => ({ id: idOf(e), sel: selOf(e), position: getComputedStyle(e).position, fraction: r1(k / n) })),
          msg: `${Math.round(frac * 100)}% covered` });
      }
    }
    return out;
  }

  // ---- contrast (DOM walk; flags compositing cases for pixel fallback) ----
  function parseColor(s) {
    const m = s.match(/rgba?\(([^)]+)\)/);
    if (!m) {
      const c = document.createElement('canvas').getContext('2d'); c.fillStyle = s; c.fillRect(0, 0, 1, 1);
      const d = c.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255];
    }
    const p = m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  const over = (top, bot) => { const a = top[3] + bot[3] * (1 - top[3]); if (!a) return [0, 0, 0, 0]; return [0, 1, 2].map((i) => (top[i] * top[3] + bot[i] * bot[3] * (1 - top[3])) / a).concat(a); };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

  function contrast(ts, o) {
    const out = [], pixel = [];
    for (const el of ts) {
      if (!visible(el) || !hasOwnText(el) || hiddenVisually(el)) continue;
      const cs = getComputedStyle(el);
      if (parseFloat(cs.opacity) === 0) continue;
      const size = parseFloat(cs.fontSize), bold = parseInt(cs.fontWeight) >= 700;
      const large = size >= 24 || (bold && size >= 18.66);
      const need = large ? 3 : 4.5;
      let fg = parseColor(cs.color);
      const reasons = new Set();
      for (let p = el; p; p = p.parentElement) {
        const ps = getComputedStyle(p);
        if (parseFloat(ps.opacity) < 1) reasons.add('opacity');
        if (ps.mixBlendMode !== 'normal') reasons.add('blend-mode');
        if (ps.filter !== 'none') reasons.add('filter');
      }
      if (cs.textShadow !== 'none') reasons.add('text-shadow');
      let r = el.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight || r.right < 0 || r.left > innerWidth) { el.scrollIntoView({ block: 'center', inline: 'center' }); r = el.getBoundingClientRect(); }
      const ch = chars(el, 40);
      const pt = ch.length ? [(ch[0].l + ch[0].r) / 2, (ch[0].t + ch[0].b) / 2] : [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
      let stack = document.elementsFromPoint(pt[0], pt[1]).filter((e) => !e.closest('[data-lp-overlay]'));
      const at = stack.indexOf(el);
      stack = at >= 0 ? stack.slice(at) : (() => { const a = []; for (let p = el; p; p = p.parentElement) a.push(p); return a; })();
      const layers = [];
      for (const e of stack) {
        const es = getComputedStyle(e);
        if (es.backgroundImage !== 'none') reasons.add(/gradient/.test(es.backgroundImage) ? 'gradient' : 'image');
        if (e.tagName === 'IMG' || e.tagName === 'VIDEO' || e.tagName === 'CANVAS') reasons.add('image');
        if (es.backdropFilter && es.backdropFilter !== 'none') reasons.add('backdrop-filter');
        if (es.mixBlendMode !== 'normal') reasons.add('blend-mode');
        for (const pe of ['::before', '::after']) {
          const ps = getComputedStyle(e, pe);
          if (ps.content !== 'none' && ps.content !== 'normal' && (ps.backgroundImage !== 'none' || parseColor(ps.backgroundColor)[3] > 0)) reasons.add('pseudo-element');
        }
        const bg = parseColor(es.backgroundColor);
        if (bg[3] > 0) layers.push(bg);
        if (bg[3] >= 1 || reasons.size) break;
      }
      if (!reasons.size && !layers.some((l) => l[3] >= 1)) reasons.add('no-opaque-background');
      const base = { probe: 'contrast', id: idOf(el), sel: selOf(el), fg: hex(fg), need, size };
      if (fg[3] < 1) base.fgAlpha = Math.round(fg[3] * 100) / 100; // e.g. oklab(... / 0.5): composited per pixel later
      if (reasons.size) { pixel.push({ ...base, reasons: [...reasons] }); continue; }
      let bg = [255, 255, 255, 1];
      for (let i = layers.length - 1; i >= 0; i--) bg = over(layers[i], bg);
      fg = over(fg, bg);
      const cr = ratio(fg, bg);
      if (cr < need || o.all) out.push({ ...base, bg: hex(bg), ratio: Math.round(cr * 100) / 100, ok: cr >= need || undefined, msg: cr < need ? `contrast ${cr.toFixed(2)} < ${need}` : undefined });
    }
    scrollTo(0, 0);
    return { out, pixel };
  }

  function rectOf(id) {
    const el = document.querySelector(`[data-lp="${id}"]`);
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    const ch = chars(el, 400);
    const r = el.getBoundingClientRect();
    if (!ch.length) return { x: r.left, y: r.top, w: r.width, h: r.height };
    const x0 = Math.max(r.left, Math.min(...ch.map((c) => c.l))), x1 = Math.min(r.right, Math.max(...ch.map((c) => c.r)));
    const y0 = Math.max(r.top, Math.min(...ch.map((c) => c.t))), y1 = Math.min(r.bottom, Math.max(...ch.map((c) => c.b)));
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }

  function idsFor(sel) {
    const s = new Set();
    for (const e of document.querySelectorAll(sel)) { s.add(idOf(e)); for (const d of e.querySelectorAll('*')) s.add(idOf(d)); }
    return [...s];
  }

  function applyFixture(slotSel, text) {
    const slots = [...document.querySelectorAll(slotSel)];
    for (const s of slots) { s.textContent = text; if (s.hasAttribute('title')) s.setAttribute('title', text); }
    return slots.length;
  }

  function run(o) {
    tagIds();
    const ts = targets(o.selector);
    const res = [];
    const P = o.probes;
    if (P.includes('overflow')) res.push(...overflow(ts));
    // house rule: runs when configured, or when asked for explicitly on a selector
    if (P.includes('lines') && (o.maxLines || o.explicit)) res.push(...lineProbe(ts, { ...o, maxLines: o.maxLines || 2 }));
    if (P.includes('truncated')) res.push(...truncated(ts, o));
    if (P.includes('occluded')) res.push(...occluded(ts, o));
    let pixel = [];
    if (P.includes('contrast')) { const c = contrast(ts, o); res.push(...c.out); pixel = c.pixel; }
    return { results: res, pixel, scope: ts.map(idOf) };
  }

  // Set-of-Mark overlay: outline + numeric label for each id
  function mark(ids, labels = {}) {
    unmark();
    const layer = document.createElement('div');
    layer.setAttribute('data-lp-overlay', '');
    layer.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:2147483647;pointer-events:none';
    const boxes = [];
    for (const id of ids) {
      const el = document.querySelector(`[data-lp="${id}"]`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const x = r.left + scrollX, y = r.top + scrollY;
      const b = document.createElement('div');
      b.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${r.width}px;height:${r.height}px;outline:2px solid #ff00aa;outline-offset:-1px`;
      const t = document.createElement('div');
      t.textContent = labels[id] || id;
      t.style.cssText = `position:absolute;left:${x}px;top:${Math.max(0, y - 14)}px;font:bold 11px/14px monospace;background:#ff00aa;color:#fff;padding:0 3px`;
      layer.append(b, t);
      boxes.push({ x, y, w: r.width, h: r.height });
    }
    document.body.append(layer);
    return boxes;
  }
  function unmark() { document.querySelectorAll('[data-lp-overlay]').forEach((e) => e.remove()); }
  function defaultMarks() {
    tagIds();
    return targets('body').filter((el) => visible(el) && (hasOwnText(el) || el.matches('a,button,input,select,textarea,img'))).map(idOf).slice(0, 80);
  }

  window.__lp = { run, rectOf, idsFor, applyFixture, tagIds, mark, unmark, defaultMarks, selOf: (id) => selOf(document.querySelector(`[data-lp="${id}"]`)) };
})();
