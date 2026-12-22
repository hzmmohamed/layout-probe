# layout-probe

A prototype that tests one idea: **for front-end layout checks, an agent should
query the rendered DOM's geometry and computed styles with code, not take
screenshots and read pixels.**

It has four parts:

- `bin/layout-probe.mjs`: a CLI that loads a page in headless Chromium
  (Playwright) and runs probes. It prints JSON **only for failures** and is
  silent with exit 0 when the page is clean.
- `skill/SKILL.md`: an Agent Skill (also readable by Codex and OpenCode) that
  tells an agent to run the probes first, and to take a cropped Set-of-Mark
  screenshot only for compositing effects or "does it look good" questions.
- `testbed/`: 10 small pages with planted bugs, 3 clean controls, and the
  ground truth in `answers.json`.
- `experiment/`: an A/B harness. Setup A has screenshots only. Setup B has the
  probe skill, with screenshots allowed as a fallback.

**Result so far.** The A/B experiment ran on Haiku, Sonnet, Opus and Fable, 3
runs each, with the same "find the layout bugs" prompt for both setups. With
the probe skill, **every model found 10/10 planted bugs with 0 false alarms in
every run**, using 2–5× fewer tokens and finishing 1.7–4× faster. With
screenshots only, models found 7–9/10 and raised one false alarm per run.
Details and caveats are in [Experiment](#full-matrix-4-models--ab--3-runs).

## Running it

### With Nix (recommended)

```bash
nix develop --command npm test        # or: direnv allow, then npm test
```

The flake (Linux, x86_64 and aarch64) provides Node 22 and nixpkgs' Playwright
**headless shell** only, not full Chromium, Firefox or WebKit. It points
`LAYOUT_PROBE_CHROMIUM` at that shell, pins fonts to DejaVu so line counts and
widths are the same on every machine, and runs `npm ci` on first entry. CI
(`.github/workflows/test.yml`) runs the same command.

### Without Nix

Install `playwright-core`, then point the CLI at any Chrome or Chromium
binary. The testbed was written against DejaVu Sans, so with other fonts the
line counts on the title pages can differ.


```bash
npm ci                         # playwright-core only; no browser download
export LAYOUT_PROBE_CHROMIUM=/path/to/chrome   # skip when inside the Nix dev shell
node bin/layout-probe.mjs matrix testbed/c01-toolbar.html --fixtures original
node bin/layout-probe.mjs check  testbed/c04-article.html --width 375 --probes occluded
node bin/layout-probe.mjs shot   testbed/c04-article.html --width 375 --ids 9,12 --out /tmp/s.png
node bin/layout-probe.mjs matrix testbed/*.html --fixtures original   # several pages; failures carry "page"
npm test                       # scores the CLI against testbed/answers.json
```

**Chromium.** The CLI never downloads a browser. If `$LAYOUT_PROBE_CHROMIUM` is
set (the Nix dev shell sets it), it uses that. Otherwise it looks for a
Nix-store `playwright-chromium-headless-shell`, then for `chromium` on PATH.
The testbed passes on Chrome for Testing 156 and 159 and on ungoogled-chromium
158. The headless shell starts about 3× faster than full Chromium.

### Probes

| probe | how | fails when |
|---|---|---|
| `overflow` | `scrollWidth > clientWidth` (and height), skipping scroll containers and intentional ellipsis | content spills out of its box. It reports the innermost culprit and also flags `html` when the page scrolls sideways |
| `lines` | a `Range.getClientRects()` rect for each character, grouped into line boxes | a title has more than `maxLines` lines. `breaks` lists the text of each line |
| `truncated` | character rects compared with the clip box (and the ellipsis width). JS truncation is detected as `…` plus a `title` | the cut is harmful: the **start** is hidden (including RTL text in an LTR box), or the **end** is hidden while the tail carries identity (`.pdf`, `v7`, a number). `side` is start, middle or end |
| `occluded` | a 7×3 grid of `elementsFromPoint` samples | something that is not the element, an ancestor or a descendant is on top. Reports the covering element (its nearest fixed, sticky or absolute ancestor) and the fraction covered |
| `contrast` | text colour composited over the stack under the first glyph | WCAG ratio < 4.5 (< 3 for large text). If the walk hits a gradient, image, `opacity`, a blend mode or a filter, it switches to **pixels**: two cropped screenshots, with and without the text, give the glyph colour and the background under each glyph. These results are flagged `pixelBased: true` |
| `lint` | **one CDP `DOMSnapshot.captureSnapshot`** call (bounds and computed styles for every node) | a gap between siblings is off the spacing scale, a left edge is 0.5–3px off its siblings' common edge, there are more than `maxFontSizes` distinct sizes, or a colour is not in `colorTokens` |
| `matrix` | widths 320/375/768/1024/1440 × fixtures (empty, 1 char, long, 200-char URL, German compounds, CJK, RTL, emoji/ZWJ) injected into `[data-slot]` | reports failures only. Identical failures are merged across widths (`vw: [320,375]`) |

The spacing scale, colour tokens and thresholds live in `layout-probe.config.json`
(the nearest one above the page is used) or come from `--config`.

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
extra was reported on any page. As a sanity check, the CLI was run on a copy of
the profile-card control with `overflow-wrap` and `dir="auto"` stripped. The
matrix flagged the URL and German fixtures overflowing at every width, and RTL
truncation at 320px. On this machine a page takes about 0.25 s with original
content and 2–3 s for the full matrix. The gradient control takes about 17 s
because of the pixel fallback.

## Experiment

`node experiment/run.mjs --setup A|B --model <m> [--runs N] [--budget USD]`

- Both setups get the same prompt (`experiment/prompt.md`, "find the layout
  bugs"). They differ only in `TOOLS.md` and the tools they can use:
  - **A**: `screenshot` (a plain PNG at any width) plus Read to view it.
  - **B**: `layout-probe` plus the skill at `.claude/skills/layout-probe/`.
    `layout-probe shot` covers screenshots.
- Each run gets a fresh sandbox with the pages (no `answers.json`). Reading
  `site/**` is denied in both setups, so neither can just read the CSS. Runs use
  `--setting-sources project` and `--strict-mcp-config`, so user hooks,
  plugins and MCP servers don't leak in.
- Grading is deterministic: a planted bug counts as found if a finding has the
  same file and category. Any other finding is a false alarm, and alarms on
  control pages are counted separately. The harness records wall time, total
  tokens, cost and turns.
- Results follow skill-creator's layout
  (`runs/iteration-N/eval-0-testbed/<config>/run-K/grading.json` and
  `timing.json`). That means
  `python -m scripts.aggregate_benchmark experiment/runs/iteration-1 --skill-name layout-probe`
  from the skill-creator directory produces `benchmark.json` and `benchmark.md`.
  Its description-trigger evals (`run_eval.py`) didn't fit, because this task
  invokes the skill explicitly.

### Pilot

Sonnet on setup B, 1 run, $3 budget cap (`experiment/results/pilot-B-sonnet/`):

| metric | result |
|---|---|
| planted bugs found | **10 / 10** (including the compositing gradient one) |
| false alarms | **0** (0 on controls) |
| tokens (in + cache + out) | 73,499 (2,408 output) |
| wall time | 26 s |
| turns | 7 |
| cost | $0.096 |
| screenshots taken | 0 |

The findings repeat the probe output almost word for word: the same
selectors and the same numbers (1.18 and 2.56 contrast, 18px gap, 67%
covered). Each page-level `html` overflow was merged with its innermost
culprit, as the skill says, and the `shots/` directory was empty. The JSON
output doesn't record which commands ran, so this comes from reading the
artifacts. To keep transcripts, switch the harness to `--output-format
stream-json`.

**Caveats.** The CLI was tuned on this testbed until it found exactly the
planted bugs, so B mostly measures whether the agent reads probe output
faithfully. It doesn't measure how well the probes generalise. That needs a
held-out testbed (next steps).

**First attempt was blocked** (`blocked-first-attempt.grading.json`: 0/10, 16 s,
$0.07). The skill told the agent to run `node bin/layout-probe.mjs`, a repo
path that doesn't exist in the sandbox, and the sandbox denied `ls` and shell
loops, so the agent gave up without findings. Three fixes followed: the skill
now names the `layout-probe` command, the CLI takes several pages per call, and
`TOOLS.md` lists the pages. A Haiku smoke test (`--prompt`, about $0.01)
checked the sandbox before the real rerun. For future harness changes, run a
smoke test first.

### Full matrix: 4 models × A/B × 3 runs

Per-run gradings, timings and findings are in `experiment/results/matrix/`, and
skill-creator's aggregate is in `benchmark.md`. Each cell below is the mean over
the runs that completed.

| model | setup | bugs found (per run) | false alarms | tokens | wall time | turns | screenshots | cost* |
|---|---|---|---|---|---|---|---|---|
| Haiku 5.5 | **B** probe | **10, 10, 10** | **0** | 145k | **33 s** | 10 | 0 | $0.007 |
| | A shots | 7, 8 (+1 aborted) | 1 | 381k | 72 s | 65 | 30 | $0.021 |
| Sonnet 5.5 | **B** probe | **10, 10, 10** | **0** | **74k** | **27 s** | 7 | 0 | **$0.070** |
| | A shots | 9, 9, 8 | 1 | 153k | 45 s | 35 | 15 | $0.145 |
| Opus 5.5 | **B** probe | **10, 10, 10** | **0** | **69k** | **39 s** | 8 | 0 | **$0.151** |
| | A shots | 8, 8, 9 | 1 | 326k | 87 s | 56 | 26 | $0.558 |
| Fable 5.2 | **B** probe | **10, 10, 10** | **0** | **65k** | **30 s** | 7 | 0 | **$0.305** |
| | A shots | 9, 9, 9 | 1 | 326k | 122 s | 77 | 37 | $1.442 |

\* Cost is `total_cost_usd` as reported by Claude Code for each session.

**Headline.** All 12 probe-skill runs found all 10 bugs with no false alarms,
on every model. Without the probes, no screenshot-only run did better than
9/10. The probe runs used 2–5× fewer tokens and finished 1.7–4× faster. They
also took no screenshots, even though screenshots were allowed. With the
probes, Haiku matched Fable's accuracy at about 1/40 of Fable's cost.

**What screenshots miss.** Every model missed the **18px off-scale gap** in
most A runs (9 of 11). A 2px spacing difference is invisible at screenshot
resolution. The **Hebrew name cut at its start** was missed in 5 of 11. The
cut is visible, but which end is "wrong" depends on knowing the text runs
right to left. A did find the 2px misaligned field reliably, along with both
contrast bugs, the header occlusion, the 3-line title and the wrong-end file
names.

**Stronger models don't close the gap with screenshots.** Fable on A is the
most thorough: it takes 37 screenshots per run, about 2.5× Sonnet's 15. Its
accuracy is no better than Sonnet's (9/10), and it costs 10× more.

**The control "false alarm" is a ground-truth question.** All 11 finished A
runs, across all four models, flagged the same thing: the job title on the
clean profile-card control is always cut with an ellipsis, even at 1440px. The
testbed calls this intended, and the probe deliberately doesn't flag
end-truncated prose. But four models agreeing on it independently suggests
it's a reasonable UX complaint. B's zero here partly reflects that the probe's
rule and the ground truth share the same opinion.

**Aborted run.** Haiku A run 1 (`without_skill-claude-haiku-5-5/run-1`) tried
`ls` first, was denied, and then stopped and asked for permission instead of
using its `screenshot` tool. It never looked at a page, so it is excluded from
the means. The other two Haiku A runs used the same sandbox without problems.

**Caveats.**
- B was tested on the testbed the CLI was tuned on.
- The testbed is small and synthetic: one component per page, and the bugs
  were planted by the same author who wrote the probes.
- Grading matches findings on file and category, so it can't tell a vague
  finding from a precise one.

## Next steps

1. **Held-out testbed.** Write a second set of planted bugs *after* freezing
   the CLI, so B is tested on generalisation, not on the bugs it was tuned on.
2. **Harder testbed.** Real pages are noisy. Add a few real-world pages with
   unplanted and planted bugs, and measure how often the lint fires on
   legitimate design (centered content, optical alignment, distributed flex
   space).
3. **Scroll and state.** Probes only see the page after `load`. Add scroll
   positions (a sticky header over anchored sections) plus hover and focus
   states.
4. **Warm browser / MCP.** The CLI takes about 0.25–0.5 s per page and width
   cold. Build an MCP server only if agents loop over many probe calls in a
   session and startup shows up in wall time.
5. **Contrast precision.** Sample several glyph points per element instead of
   the first glyph, and handle `::before`/`::after` backgrounds.
6. **Revisit the truncation control.** Decide whether an always-truncated
   role line is a bug. If it is, make the probe flag end truncation that hides
   text at every width. If not, give the control room to show the text at
   wide widths.

## License

MIT, see [LICENSE](LICENSE).
