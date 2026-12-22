# layout-probe

**Check web layouts by measuring the page, not by looking at screenshots.**

When a coding agent needs to know whether a layout is broken, the usual move
is to take a screenshot and squint at it. But most layout bugs are numbers:
is the content wider than its box, how many lines does this title wrap to,
what sits on top of this button, what's the contrast ratio of this text?
`layout-probe` loads the page in headless Chromium, runs a set of checks
(*probes*) that measure those things, and prints JSON only when something
fails.

```console
$ layout-probe check testbed/c04-article.html --width 375
[{"probe":"occluded","sel":"body > main > h1","msg":"81% covered",
  "by":[{"sel":"body > header.site-header","position":"fixed"}], ...}]

$ layout-probe check testbed/c12-settings.html --width 375
$                                   # clean page: no output
```

Exit code 0 means clean and 1 means failures were printed, so it drops
straight into CI. It works on local files and on any URL, including a local
dev server.

It comes with an [agent skill](skill/SKILL.md): a short Markdown instruction
file, in Claude Code's skill format, that tells a coding agent to run the
probes first and take a screenshot only when measurements can't answer the
question.

## Does it help?

We gave agents the same task ("find the layout bugs") on 13 small test pages:
10 with a planted bug each, plus 3 clean ones. One setup had **screenshots
only**; the other had **the probe skill**. Four Claude models (Haiku 5.5,
Sonnet 5.5, Opus 5.5 and Fable 5.2) ran each setup 3 times.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/results-dark.svg">
  <img alt="Per model, probe-skill runs all find 10 of 10 bugs with fewer tokens and less time; screenshot-only runs find 7 to 9" src="docs/img/results-light.svg">
</picture>

- **With the probes, every model found all 10 bugs in every run, with no
  false alarms.** With screenshots only, runs found 7–9 and raised one false
  alarm each.
- **The probe runs used 2–5× fewer tokens and finished 1.7–4× faster.**
- **Screenshots miss what's small or needs knowledge**: an 18px gap where the
  design says 16px (missed in 10 of 11 runs), and a Hebrew name cut at the
  wrong end (missed in 6 of 11).
- **A bigger model doesn't fix it.** Fable took about 37 screenshots per run
  and still found 9 of 10.

**Caveat:** the probes were tuned on these same pages, so this is a best case.
Details: [the experiment](docs/EXPERIMENT.md) and the
[gallery of test pages](docs/TESTBED.md).

## And on real websites?

We also ran the probes on 10 live sites (Wikipedia, GOV.UK, Stripe and
others). LLM agents then checked every finding on a cropped screenshot,
working to a fixed rubric.

- **Contrast works well.** 27 of the 28 real problems found were WCAG
  contrast failures, including text over gradients and photos.
- **The layout probes found almost nothing real on finished sites:** 1 real
  issue in 57 findings. On a polished site, odd-looking geometry is usually
  deliberate. These probes are meant for catching regressions in your own UI
  while you build it, which this check didn't test.
- **It took work to get usable output.** The first version reported 2,614
  findings across the 10 sites, mostly noise. After three rounds of fixes it
  reports 134, and about 1 in 5 is a real problem worth filing.

Full write-up: [docs/REAL-WORLD.md](docs/REAL-WORLD.md).

## Quick start

**With Nix** (Linux; tested on x86_64). The dev shell brings Node and a
headless Chromium, so there's nothing to download by hand:

```bash
git clone https://github.com/hzmmohamed/layout-probe && cd layout-probe
nix develop --command npm test     # runs the probes against the test pages
```

**Without Nix:** you need Node 22 or newer (tested on 22 and 24). Run
`npm ci`, then point the tool at any Chrome or Chromium with
`export LAYOUT_PROBE_CHROMIUM=/path/to/chrome`. The tool never downloads a
browser itself. There's no npm package yet.

**Try it on a page:**

```bash
node bin/layout-probe.mjs check  https://example.com --width 375
node bin/layout-probe.mjs matrix my-page.html            # 5 widths (+ stress content in data-slot elements)
node bin/layout-probe.mjs shot   my-page.html --ids 12 --out shot.png   # labelled crop
```

Every finding has an `id` for the element it's about. `shot --ids` takes
those ids and saves a cropped screenshot with those elements outlined and
numbered, for the cases where you do need to look.

**Use it from an agent:** put the command on your PATH and install the skill:

```bash
ln -s "$PWD/bin/layout-probe.mjs" ~/.local/bin/layout-probe
mkdir -p ~/.claude/skills && cp -r skill ~/.claude/skills/layout-probe
```

Keep the clone where it is, because the link points into it. `SKILL.md` is a
plain Markdown file with a short header, so agents that read skills from
another folder can use the same file.

## What it checks

| probe | catches |
|---|---|
| `overflow` | content spilling out of its box; the page scrolling sideways |
| `truncated` | text cut off at the wrong end (e.g. `report-final-v7.p…`), or RTL text cut at its start |
| `occluded` | text or buttons covered by something else, such as a fixed header |
| `contrast` | text below WCAG contrast. It measures pixels when the background is a gradient or image |
| `lines` | titles wrapping to too many lines *(only when configured)* |
| `lint` | spacing off your scale, near-miss alignment, too many font sizes, colours outside your tokens *(only when configured)* |

`matrix` runs these checks at 320, 375, 768, 1024 and 1440px wide. It also
swaps stress content into elements you mark with `data-slot`: empty text, a
long sentence, an unbreakable URL, German compound words, CJK, right-to-left
text and emoji.

Your own design rules go in a `layout-probe.config.json` next to your pages.
The tool uses the nearest one above the page:

```json
{ "spacingScale": [0, 4, 8, 12, 16, 24, 32], "colorTokens": ["#0f172a", "#ffffff", "#2563eb"],
  "maxLines": 2, "alignTolerance": 3, "maxFontSizes": 6 }
```

How each probe works and when it fails: [docs/PROBES.md](docs/PROBES.md).

## What's in the repo

| path | what |
|---|---|
| `bin/`, `src/` | the CLI |
| `skill/SKILL.md` | the agent skill |
| `testbed/` | 13 test pages and their answer key (`answers.json`) |
| `experiment/` | the A/B harness, results, and the real-site runs with their triage |
| `docs/` | write-ups, charts, and the scripts that draw them |

## Status and next steps

This is a prototype. It's been tested on small synthetic pages and on 10
public sites, but not yet inside a real product's development loop. That's the
next step:

1. **Use it in a real app's build loop**, with that app's design rules and
   `data-slot` stress content. Neither was tested on the live sites.
2. **Test the skill on new bugs** written after freezing the probes, since the
   current test pages are the ones the probes were tuned on.
3. **Repeat the agent experiment on real sites**, using the triaged findings
   as a partial answer key.
4. **Cover more page states.** Probes see the page after it loads, scrolled to
   the top. They don't check other scroll positions, hover or focus.
5. **Make contrast faster** (its pixel fallback can take 20 s on a busy page),
   and add a way to mark product mockups as decorative. Mockup text was the
   biggest source of noise on real sites.

## License

MIT. See [LICENSE](LICENSE).
