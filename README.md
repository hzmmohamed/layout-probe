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

## The short answer

We tested both approaches on 13 small pages (10 with one planted bug each, 3
clean). Four Claude models (Haiku 5.5, Sonnet 5.5, Opus 5.5, Fable 5.2) got
the same task, "find the layout bugs", 3 runs per setup.

| | probes (the skill) | screenshots only |
|---|---|---|
| planted bugs found | **10/10 in all 12 runs** | 7–9/10 |
| false alarms per run | **0** | 1 |
| tokens | **2–5× fewer** | baseline |
| wall time | **1.7–4× faster** | baseline |
| an 18px gap where the design says 16px | found in 12/12 | missed in 10 of 11 |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/img/results-dark.svg">
  <img alt="Per model, probe-skill runs all find 10 of 10 bugs with fewer tokens and less time; screenshot-only runs find 7 to 9" src="docs/img/results-light.svg">
</picture>

On **10 live sites** (Wikipedia, GOV.UK, Stripe and others), the first
version reported 2,614 findings. After three rounds of fixes it reports 134,
and **about 1 in 5 is a real problem**. 27 of the 28 real problems were
contrast failures. The layout checks found **1 real issue in 57 findings**.

### Why trust this, and where not to

**It's a fair fight.** Both setups got the same pages, the same models and
the same one-line prompt. The only difference was the tool: a camera, or a
ruler. Neither could read the page's source code, so both had to judge the
page as rendered. The answer key was written before any run, kept out of the
agents' reach, and scoring was automatic. Each setup ran 3 times per model,
on four models, so one lucky or unlucky run can't carry the result.

**The result makes sense.** Most layout bugs are small numbers: 2 pixels off,
18 instead of 16, a contrast of 2.56 when 4.5 is required. A screenshot turns
those numbers into an image, and the model has to guess them back. A probe
just reports the number. That's why the probes were more accurate and cheaper:
the agents took 15–37 screenshots each, and every image costs far more tokens
than a few lines of JSON.

**We tried to prove ourselves wrong.** We wrote both the probes and the test
pages, which is an easy way to fool yourself. So we also ran the probes on 10
real websites with no answer key and checked every finding. That's where the
limits showed up. The contrast check held up; the layout checks mostly flagged
things that were deliberate.

**What it doesn't prove:**
- The test is small: 13 pages, 3 runs per setup.
- The test pages suit the probes, because the probes were tuned on them.
- A finding counts if it names the right page and kind of bug, so a vague
  answer scores the same as a precise one.
- The real-site findings were checked by AI agents with a fixed rubric, not
  by the sites' own developers.

**So, in plain terms:** for questions with a measurable answer, a ruler beats
a camera, and this experiment shows that clearly. How much better it is on
your own app, day to day, hasn't been tested yet.

### Does it replace screenshots? No.

It replaces them for one large class of question, not all of them.

**Where probes win: anything that's a measurement.** That means overflow,
spacing against a scale, near-miss alignment, how many lines a title wraps to,
what covers what, contrast ratios, and which end of a text got cut.
Screenshots are worse here and cost more. A model can't see 2px, and it can't
reliably tell which end of right-to-left text matters. A stronger model
doesn't close the gap: Fable took about 37 screenshots per run and still
missed things.

**Where screenshots are still needed:**
- **Judgement.** Every screenshot run flagged a job title that the "clean"
  test page always cuts off. The probes didn't, because cutting the end of
  ordinary text is a rule they allow on purpose. Probes only find what someone
  thought to measure.
- **Composited visuals.** Contrast over gradients and photos is measured from
  pixels anyway. The probes' best real-site findings (white text on a photo,
  copy over a gradient) came from their built-in screenshot fallback. The
  winning setup is a hybrid, not a replacement.
- **Images, canvas, icons, and "does this look good".** There's nothing to
  measure in the DOM.
- **Confirming leads on finished sites.** Layout findings there are mostly
  deliberate design, so look before you file.

**What we don't know yet:**
- The 10/10 is a best case, because the probes were tuned on those pages.
- The screenshots-vs-probes comparison hasn't run on real sites.
- On real sites we measured how often findings are right, not how much is
  missed.
- The tool hasn't been used inside a real app's development loop, which is
  where the layout checks should matter most.

**In one line: measure first, look second.** Use probes by default for
layout questions you can measure, because they're more accurate, cheaper and
repeatable. Keep screenshots for composited visuals, judgement calls and
confirming a lead.

More detail: [the experiment](docs/EXPERIMENT.md), [the real-site
check](docs/REAL-WORLD.md), and the [gallery of test pages](docs/TESTBED.md).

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
