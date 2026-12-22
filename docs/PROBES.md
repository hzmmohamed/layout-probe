# Probe reference

What each probe measures, when it fails, and how it was checked against the
testbed. For a quick overview, start with the [README](../README.md).

## Probes

| probe | how | fails when |
|---|---|---|
| `overflow` | `scrollWidth > clientWidth` (and height) on in-flow content: positioned decorations and pseudo-elements are switched off while measuring. Scroll containers, clipped overflow, floats, table cells, rotated boxes, negative-margin gutters and overhangs under 3px are skipped | content spills out of its box. It reports the innermost culprit and also flags `html` when the page scrolls sideways (measured on the page as-is) |
| `lines` *(house rule)* | a `Range.getClientRects()` rect for each character, grouped into line boxes | a title has more than `maxLines` lines. `breaks` lists the text of each line. Runs only when `maxLines` is configured or a `--selector` is given |
| `truncated` | character rects compared with the clip box (and the ellipsis width). JS truncation is detected as `…` plus a `title` | the cut is harmful: the **start** is hidden (including RTL text in an LTR box), or the **end** is hidden while the tail carries identity (`.pdf`, `v7`, a number). `side` is start, middle or end |
| `occluded` | `elementsFromPoint` at glyph centres (for text) or a 7×3 grid (for controls) | something that is not the element, an ancestor, a descendant, a neighbouring inline run or an identical text copy is on top. Reports the covering element (its nearest fixed, sticky or absolute ancestor) and the fraction covered |
| `contrast` | text colour (with alpha) composited over the stack under the first glyph | WCAG ratio < 4.5 (< 3 for large text). If the walk hits a gradient, image, `opacity`, blend mode, filter or pseudo-element background, or finds nothing opaque, it switches to **pixels**. The foreground comes from CSS (from pixels only when opacity, blend or filter alter it). The background comes from a screenshot with all text hidden, under every glyph pixel, worst 10%. Results are flagged `pixelBased: true` |
| `lint` *(house rules)* | **one CDP `DOMSnapshot.captureSnapshot`** call (bounds and computed styles for every node) | Each rule runs only when its parameter is configured: a gap off `spacingScale`, a left edge within `alignTolerance` px of its siblings' common edge, more than `maxFontSizes` distinct sizes, or a colour not in `colorTokens` |
| `matrix` | widths 320/375/768/1024/1440 × fixtures (empty, 1 char, long, 200-char URL, German compounds, CJK, RTL, emoji/ZWJ) injected into `[data-slot]` | reports failures only. Identical failures are merged across widths (`vw: [320,375]`) |

The spacing scale, colour tokens and thresholds live in `layout-probe.config.json`
(the nearest one above the page is used) or come from `--config`. Without a
config, only the universal probes run (overflow, truncated, occluded,
contrast). Repeated findings are grouped into one record with `count` and
`ids`. Text that is hidden from sight but kept for screen readers is skipped:
sr-only, `font-size:0` or off-screen labels, and `opacity:0` layers. Pages are
loaded with `prefers-reduced-motion: reduce` and CSP bypassed, so the probe
script can run.

**DOMSnapshot verdict.** It made the whole-page design lint simpler: one round
trip returns flat arrays of bounds and styles, with no in-page traversal code.
For the per-element probes, page JS was simpler because it needs
`elementsFromPoint`, `Range` rects for each character, and live
`scrollWidth`/`clientWidth`, none of which the snapshot gives directly. The
snapshot's text boxes per line fragment could replace the character-rect walk
in `lines`. That hasn't been tried.

## Testbed result (CLI vs ground truth)

`npm test` runs bug pages at all 5 widths with their original content, and runs
the controls through the full 5 × 9 fixture matrix:

```
c01-toolbar.html       toolbar-overflow       FOUND
c02-product-card.html  title-3-lines          FOUND
c03-file-list.html     truncate-wrong-end     FOUND
c04-article.html       header-covers-content  FOUND
c05-hero.html          gradient-contrast      FOUND  compositing (pixel fallback)
c06-stats.html         offscale-gap           FOUND
c07-form.html          misaligned-field       FOUND
c08-link-card.html     url-breaks-card        FOUND
c09-contacts.html      rtl-truncation         FOUND
c10-notice.html        low-contrast-meta      FOUND
c11-profile-card.html  (control)              clean   (45 width×fixture combos)
c12-settings.html      (control)              clean
c13-nav.html           (control)              clean   (gradient nav: pixel path passes)
PASS: every non-compositing planted bug found, controls clean
```

All 10 planted bugs were found, including the compositing one, and nothing
extra was reported on any page. The [testbed gallery](TESTBED.md) shows
every page at 375px with the probe's findings drawn on it, next to how often
the screenshot-only agents found each bug. As a sanity check, the CLI was run on a copy of
the profile-card control with `overflow-wrap` and `dir="auto"` stripped. The
matrix flagged the URL and German fixtures overflowing at every width, and RTL
truncation at 320px. On this machine a page takes about 0.25 s with original
content and 2–3 s for the full matrix. The gradient control takes about 17 s
because of the pixel fallback.

## Browser

**Chromium.** The CLI never downloads a browser. If `$LAYOUT_PROBE_CHROMIUM` is
set (the Nix dev shell sets it), it uses that. Otherwise it looks for a
Nix-store `playwright-chromium-headless-shell`, then for `chromium` on PATH.
The testbed passes on Chrome for Testing 156 and 159 and on ungoogled-chromium
158. The headless shell starts about 3× faster than full Chromium.

