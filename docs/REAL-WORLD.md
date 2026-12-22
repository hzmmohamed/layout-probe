# Beyond the testbed: layout-probe on 10 live sites

The testbed is 13 single-component pages written by the same author as the
probes, so it says little about real products. This is what happened when the
probes ran against 10 production pages:

- Wikipedia
- Hacker News
- a GitHub repo page
- MDN
- GOV.UK
- BBC News
- Stripe
- nixos.org
- tailwindcss.com
- linear.app

Each page ran at 375px and 1280px on 2026-12-22, with no configuration. Every
finding was then checked on a cropped screenshot by LLM triage agents
working to a fixed rubric (see [Limits](#limits)).

## Bottom line

- **The first version was unusable on real pages.** It printed 29–504 findings
  per site (2,614 in total, about 150k tokens of JSON), mostly noise. Over three
  rounds of fixes, each aimed at a noise cause found in triage, the output fell
  to **134 findings (about 10k tokens)**. Precision doubled, and every real
  finding from the earlier round is still reported.
- **Contrast is the probe that transfers.** 27 of the 28 real findings are
  WCAG contrast failures:
  - Hacker News's grey on beige (3.54:1, on 232 elements)
  - Wikipedia's navbox links (3.49–4.38:1)
  - Tailwind's sky-500 inline code (2.71:1) and its white label over a photo
  - Stripe's purple hero copy over a gradient
  These are exactly the cases where a screenshot reader has to guess. The probe
  computes the ratio, and falls back to pixels when the background is
  composited.
- **The geometry probes found almost nothing real on finished sites.**
  Overflow, truncation and occlusion produced 57 findings at v3: **1 real** (a
  demo panel cut off at 375px on tailwindcss.com), 21 debatable and 35 noise.
  Production pages are already polished, and what still measures as geometrically
  odd is mostly deliberate: gutters, mockups, rotated labels, marquees. These
  probes earn their keep where the testbed shows them working: on *your own* UI
  while you change it, with your design rules and content fixtures switched on.
- **Fixing noise was tractable.** The noise came in named, recurring patterns
  such as negative-margin grid gutters, rotated labels and screen-reader-only
  text. Each fix removed a whole pattern without losing a real finding. What's
  left is mostly a judgement call (text inside product mockups) rather than
  mis-measurement.

## How much it prints

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/realworld-funnel-dark.svg">
  <img alt="Findings per page fell from 29-504 at v0 to 1-45 at v3, on a log scale" src="img/realworld-funnel-light.svg">
</picture>

| version | what changed | findings (20 page loads) | JSON size |
|---|---|---|---|
| v0 | The testbed CLI as-is, plus two crash fixes the first attempt needed: 5 of 10 sites' Content-Security-Policy blocked the injected probe script (now `bypassCSP`), and pixel contrast crashed on off-screen text. | 2,614 | ~150k tokens (max ~18k per page) |
| v1 | The "house rules" (`lines`, spacing/alignment/font-size/token lint) now run only when a config enables them: "titles ≤ 2 lines" is one project's rule, not a defect on BBC News. Screen-reader-only text and glyph ink overflowing tight line-height are skipped. Repeats are grouped (one Hacker News colour pair = 1 finding with `count: 232`). | 473 | ~33k tokens |
| v2 | Overflow is measured on in-flow content: absolutely positioned decorations are switched off while measuring, clipped overflow counts as intentional, and overhangs under 3px are ignored. | 267 | ~18k tokens |
| v3 | Fixes for the v2 triage's top noise causes (table below), plus `prefers-reduced-motion` and a wait for network idle. | 134 | ~10k tokens (max ~2.2k per page) |

## What the findings were

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/realworld-triage-dark.svg">
  <img alt="Triage by probe: contrast 35% real at v3; overflow, truncated and occluded almost all debatable or noise; overall 11% real at v2, 21% at v3" src="img/realworld-triage-light.svg">
</picture>

| | v2 | v3 |
|---|---|---|
| findings | 233 | 134 |
| real | 26 (11%) | **28 (21%)** |
| debatable | 45 | 25 |
| noise | 162 | 81 |
| v2's real findings still reported | | **26 / 26** |

Every v2 finding was triaged, along with every v3 finding that wasn't
identical to one already judged. Identical means same site, width, probe,
selector and colours or message; those carried their verdict over. The 34
findings from v2's Linear 375px capture are excluded because that page loaded
without its CSS (v3 waits for network idle). Raw verdicts with a one-line
reason each are in `experiment/realworld/v*/triage/`, and the totals are in
`experiment/realworld/triage-summary.json`.

### Real findings (examples)

| | |
|---|---|
| <img src="img/realworld/real-hn-contrast.png" width="360"> | **Hacker News**: `#828282` on `#f6f6ef` is 3.54:1. It covers ranks, points, ages and comment links on 232 elements, all reported once. |
| <img src="img/realworld/real-wikipedia-navbox.png" width="360"> | **Wikipedia navbox**: the `[show]` toggles are `#36c` on `#ccf`, 3.49:1. The related navbox links come in at 4.05–4.38:1. |
| <img src="img/realworld/real-tailwind-photo-label.png" width="360"> | **tailwindcss.com**: a white label over a light house photo, measured from pixels at about 2.2:1. This is the case screenshots are *for*, and the probe got it from pixels automatically. |
| <img src="img/realworld/real-stripe-gradient.png" width="360"> | **Stripe**: the hero copy turns purple over a pink/lilac gradient, measured from pixels at about 2:1 for large text. |
| <img src="img/realworld/real-tailwind-truncated.png" width="300"> | **tailwindcss.com at 375px**: a fixed-width demo panel cuts the *start* of its heading ("mance"). This is the only real geometry finding. |

### Noise, and what removed it

| example | cause | count at v2 | fix | v3 |
|---|---|---|---|---|
| <img src="img/realworld/noise-tailwind-rotated.png" width="160"> | **rotated labels**: a -45° label is wider than its column before rotation | 33 | Skip rotated, skewed or scaled boxes. v2's attempt to switch transforms off during measurement had *caused* this. | 0 |
| <img src="img/realworld/noise-govuk-gutter.png" width="160"> | **negative-margin gutters**: a `.govuk-grid-row` pulls 15px past its container on purpose | 17 | Skip an overflow fully explained by the children's negative margins. | 4 |
| | **animation mid-state**: tickers, rotating locales, typing demos | 14 | Emulate `prefers-reduced-motion: reduce`. Many sites honour it. | 11 |
| <img src="img/realworld/noise-wikipedia-float-wrap.png" width="160"> | **float wrap**: a paragraph's *box* runs under the floated infobox, but its *text* wraps around it | 3 (+ 3 float-containment, 6 table rowspan) | Occlusion samples glyph centres, not the box. Overflow skips floats and table-internal boxes. | 0 |
| | **hidden labels**: icon buttons with `font-size:0` or `text-indent:-9999px` labels, `opacity:0` menus | 12 | Treated as visually hidden. | 4 |
| | **duplicate text layers**: Stripe and nixos.org stack two copies of the hero text for a blend effect | 5 (+ 6 wrong pixel readings) | Hide *all* text for the background screenshot. Ignore occlusion by an identical copy. | 1 |
| | **pseudo-element backgrounds**: the DOM walk can't see a `::before` background and assumed white | 3 | Fall back to pixels when a stacked element has a pseudo-element background, or nothing opaque is found. | 1 |
| <img src="img/realworld/noise-linear-decorative.png" width="160"> | **decorative or incidental text**: text fading out inside product mockups, arrow glyphs, class-name annotations | 17 | *Not fixed.* Whether mockup text must meet WCAG is a judgement call (WCAG exempts incidental text). This is now the biggest bucket (36). | 36 |

The contrast pixel path took three tries:
1. **v2** chose background pixels where the glyph changed most. That biases
   toward *passing* on busy backgrounds: it missed the white label on the
   house photo.
2. **The first v3 run** took the text colour from rendered pixels. Thin
   7–10px glyphs never reach full colour, so 16 small labels read too light.
3. **The final v3** takes the foreground from CSS, with alpha (Tailwind uses
   `oklab(… / 0.5)`), unless opacity, blend or filter alter it. It takes the
   background from every glyph pixel, worst 10%. Where both paths apply, the
   pixel path now agrees with the DOM walk within 0.05: 2.71 vs 2.71, 3.58 vs
   3.58, 3.77 vs 3.79.

## What this means for a real product

**Auditing someone else's finished site** (this experiment). Run `contrast`
and trust it: about a third of its findings are real, most of the rest are
decorative text, and it measures composited backgrounds a screenshot reader
can only eyeball. Treat geometry findings as leads, not bugs.

**Checking your own product while you build it** (the testbed's situation).
This is where the rest of the tool belongs, and none of it was exercised here:
- **House rules** come back on with your `layout-probe.config.json`: spacing
  scale, colour tokens, title line limits.
- **The fixture matrix** needs `data-slot` on the components you want
  stress-tested, so it can inject empty, long, URL, German, CJK, RTL and emoji
  content.
- **Geometry findings** become regression signals: a component that didn't
  overflow yesterday and does today.

None of these real sites has slots or a config, so this experiment can't say
how noisy those modes are on a large app. That's the next experiment.

**Agent ergonomics.** A page now prints about 2.2k tokens at most, against
about 18k at v0. Grouping matters as much as filtering: 232 identical Hacker News
contrast failures are one record.

**Speed.** Page load plus settling takes about 4 s (median). All non-contrast
probes together take at most 1.5 s per page. Contrast's pixel fallback is the
outlier: two screenshots per composited text element, up to 22 s on Wikipedia
and 20 s on Stripe. A warm browser wouldn't fix this. Caching
background shots per region would.

## Limits

- **Live pages change between loads** (Linear served different variants), so
  versions are compared on the same sites, not on identical DOMs.
- **Triage was done by LLM agents** viewing each crop under a fixed rubric,
  not by the sites' own engineers. "Real" means a careful reviewer would file
  it, not that the site's owners would agree.
- **Precision only, not recall.** There's no ground truth for what *else* is
  broken on these pages.
- **No interaction.** One scroll position, no hover, focus or open menus.

## Reproduce

```bash
nix develop
node experiment/realworld.mjs --out v3 --crops        # captures JSON + crops (crops are gitignored)
node experiment/carry-triage.mjs v2 v3                # carry verdicts for unchanged findings
node docs/build-realworld-charts.mjs                  # redraw the charts
```
