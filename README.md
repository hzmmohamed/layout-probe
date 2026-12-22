# layout-probe

**Check web layouts by measuring the page, not by looking at screenshots.**

When a coding agent needs to know whether a layout is broken, the usual approach
is to take a screenshot and inspect it. But most layout bugs are numbers:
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

## Results

**Question:** for layout bug detection, does an agent with the probes
outperform an agent with screenshots only?

| controlled | varied | measured |
|---|---|---|
| 13 test pages (10 with one planted bug, 3 clean); identical prompt; 6 Claude models × 3 runs; no source-code access; answer key hidden; automatic scoring | the agent's tool: probes + skill, or screenshots only | bugs found, false alarms, tokens, wall time |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/results-dark.svg">
  <img alt="Per model, probe runs find 10 of 10 bugs in every run with fewer tokens and less time; screenshot-only runs find 7 to 10, and only Opus 5.6 finds all 10 every time" src="docs/img/results-light.svg">
</picture>

With the probes, every run found every bug with no false alarms, using fewer
tokens and less time. With screenshots only, five of the six models missed at
least one bug across their runs. The exception is Opus 5.6, which found all
10 in all three runs, using 1.8× the tokens, 1.9× the time and 2.8× the cost
of its own probe runs.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/per-bug-dark.svg">
  <img alt="Share of runs that found each bug: before the 5.6 models, screenshot-only runs mostly miss the off-scale gap and often the RTL truncation; probe runs find every bug" src="docs/img/per-bug-light.svg">
</picture>

The screenshot-only misses were concentrated in two bugs: a gap 2px off the
spacing scale, and right-to-left text truncated at the wrong end. Opus 5.6 and
Sonnet 5.6 found the gap in every run, by working out pixel distances from the
screenshots; the earlier models found it in 1 of 11.

**Interpretation.** Layout defects are mostly quantities: widths, gaps, line
counts, contrast ratios, which characters are clipped. A probe returns them
directly. From a screenshot, the model has to estimate them at image
resolution. Models before 5.6 usually failed at that for differences of a few
pixels, and for properties that depend on knowing the text direction. The 5.6
models mostly succeed, so for them the probes' advantage on these pages is
mainly cost and speed: each image costs more tokens than a short JSON result.

**External check.** The probes were also run on 10 live sites with no answer
key, and each finding was reviewed.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/realworld-triage-dark.svg">
  <img alt="Real-site findings by probe: contrast findings are often real; layout findings are mostly debatable or noise" src="docs/img/realworld-triage-light.svg">
</picture>

Contrast findings transferred well. Layout findings on finished sites were
mostly deliberate design rather than defects.

**Limitations**
- Small sample: 13 pages, 3 runs per setup. With Opus 5.6 at 10/10 in both
  setups, these pages are too easy to separate the two on accuracy.
- The probes were developed on the same test pages, so the test-page results
  are an upper bound.
- Scoring matches page and bug category, so it doesn't measure how precise a
  finding is.
- The real-site findings were reviewed by LLM agents against a fixed rubric,
  and only precision was measured, not recall.
- Neither use inside an app's development loop nor a screenshots-vs-probes
  comparison on real sites has been tested.

**Scope.** Probes are suited to measurable properties. Screenshots remain
necessary for:
- contrast over gradients and images (the probes use pixels for these too);
- images, canvas and icons;
- holistic judgement, such as whether something looks right;
- confirming a probe finding before reporting it.

**Conclusion:** use probes as the default for measurable layout properties,
and screenshots as a targeted complement.

Details: [experiment](docs/EXPERIMENT.md), [real-site check](docs/REAL-WORLD.md),
[test page gallery](docs/TESTBED.md).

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
