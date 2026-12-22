---
name: layout-probe
description: Check front-end layout by querying the rendered DOM (geometry, line boxes, computed styles) instead of reading screenshots. Use when asked to find or verify layout bugs - overflow, unwanted wrapping, truncation, elements covered by sticky/fixed headers, text contrast, off-scale spacing, misalignment, responsive breakage, i18n (RTL, CJK, long words, emoji) - in an HTML page, component or local dev URL.
---

# layout-probe

Layout questions are mostly questions about numbers: is `scrollWidth` bigger
than `clientWidth`, how many line boxes does a title have, which characters
fall outside the clip box, what is on top at this point, what is the colour
behind this text. Measure them; don't squint at pixels.

## Run the probes first

Run it as `layout-probe` (on PATH; from a checkout of this repo,
`node bin/layout-probe.mjs`). It loads
the page in headless Chromium and **prints JSON only for failures**. No output
and exit 0 means clean. Exit 1 means failures were printed.

```bash
# start here for any "find the layout bugs" task: 5 widths x content fixtures
layout-probe matrix site/*.html --fixtures original   # pages as written; several pages per call
layout-probe matrix page.html                          # + stress content (needs [data-slot] elements)

# one viewport, optionally scoped
layout-probe check page.html --width 375 --selector '.card'
layout-probe check http://localhost:5173/ --probes overflow,occluded
```

| probe | fails when |
|---|---|
| `overflow` | an element's content is wider/taller than its box (innermost culprit reported), or the page scrolls horizontally |
| `lines` *(house rule)* | a title (`h1-h6`, `[class*=title]`, or `--selector`) has more than `maxLines` line boxes; `breaks` shows each line. Runs only when `maxLines` is configured (or `--max-lines`), or a `--selector` is given |
| `truncated` | text is cut and the cut is harmful: the **start** is hidden (incl. RTL text in an LTR box), or the **end** is hidden but carries identity (file extension, version, number). `side` is start / middle / end |
| `occluded` | another element (e.g. a fixed header) sits on top of text or a control; reports who covers it and what fraction |
| `contrast` | WCAG ratio below 4.5 (3 for large text). Background found by walking the stacked elements. If that hits a gradient, image, opacity, blend mode, filter or pseudo-element background, it measures pixels in a cropped screenshot instead and sets `pixelBased: true` |
| `lint` *(house rules)* | gap not on `spacingScale`, left edge within `alignTolerance` px of its siblings', more than `maxFontSizes` sizes, colour not in `colorTokens`. Each rule runs only when the config sets it |

Matrix widths are 320, 375, 768, 1024, 1440. Fixtures (replace the text of
`[data-slot]` elements, or `--slot CSS`): empty, one char, long sentence,
200-char unbreakable URL, German compounds, CJK, RTL, emoji/ZWJ. Identical
failures across widths are merged into one record with `vw: [..]`.

Spacing scale, colour tokens, max font sizes and line limits come from the
nearest `layout-probe.config.json` above the page, or `--config FILE`. With no
config, only overflow, truncated, occluded and contrast run. Those are the
universal defects; the rest are one project's design rules.

## Reading the output

Each failure has `page` (when several pages were given), `probe`, `id` (stable node id for this page), `sel` (short CSS
path), `vw` (viewport widths where it happens), `msg`, plus probe details.
Repeats are grouped: `count` and `ids` mean the same failure on several
elements, so report it once with the count.
Report each distinct problem once: a page-level `html` overflow and the
innermost overflowing element at the same widths are one bug. `fixture`
failures mean "breaks with that kind of content", not "broken as written".

Don't over-read lint: a `gap`/`align` failure is a design-system deviation,
worth reporting, but say what it is.

On finished, third-party pages, `contrast` is the reliable probe. About a third
of its findings were real WCAG failures in a 10-site check, and most of the
rest were text inside product mockups. Treat `overflow`, `truncated` and
`occluded` findings there as leads: confirm them with a `shot` before you
report them. On a page you're building, they're regression signals.

## Screenshots: only for what geometry can't answer

Take a screenshot only when:
- a `contrast` result is `pixelBased` and you want to see the composited area,
- the question is holistic ("does this look good / balanced / on-brand"),
- or something visual has no DOM signal (images, canvas, icon glyphs).

Crop it to the nodes in question and label them with node ids (Set-of-Mark)
so what you see maps back to probe output:

```bash
layout-probe shot page.html --width 375 --ids 9,12 --out /tmp/shot.png
layout-probe shot page.html --selector '.hero' --out /tmp/shot.png   # crop to selector
```

It prints `{"out": ..., "marks": {"9": "body > header.site-header", ...}}`.
Then view the PNG. Don't take full-page screenshots to hunt for bugs; run the
matrix instead.

## Setup notes

- Chromium: set `LAYOUT_PROBE_CHROMIUM` to a Chrome/Chromium binary, otherwise
  it uses a Nix-store `playwright-chromium-headless-shell` or `chromium` on PATH.
  It never downloads a browser.
- Probes see the page after `load` with fonts ready; they do not scroll, click
  or wait for client-side data. For app routes, point it at a URL where the
  state you care about is already rendered.
