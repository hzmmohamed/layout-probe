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

## Running it

```bash
npm install --offline          # playwright-core only; no browser download
node bin/layout-probe.mjs matrix testbed/c01-toolbar.html --fixtures original
node bin/layout-probe.mjs check  testbed/c04-article.html --width 375 --probes occluded
node bin/layout-probe.mjs shot   testbed/c04-article.html --width 375 --ids 9,12 --out /tmp/s.png
node bin/layout-probe.mjs matrix testbed/*.html --fixtures original   # several pages; failures carry "page"
npm test                       # scores the CLI against testbed/answers.json
```

**Chromium.** The CLI never downloads a browser. It uses `$LAYOUT_PROBE_CHROMIUM`
if that is set. Otherwise it uses a Nix-store `playwright-chromium-headless-shell`
(Chrome for Testing 156 on this machine), and if there isn't one, `chromium` on
PATH. `playwright-core@1.58.2` was installed from the local npm cache. The
system `ungoogled-chromium` 158 also works, but it starts about 3× slower.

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

### Sonnet: A (screenshots) vs B (probe skill), 3 runs each

`experiment/results/sonnet-A-vs-B/`. The summary table comes from
skill-creator's `aggregate_benchmark`:

| | B: probe skill | A: screenshots only |
|---|---|---|
| planted bugs found | **10, 10, 10** / 10 | 9, 9, 8 / 10 |
| false alarms (all on controls) | **0, 0, 0** | 1, 1, 1 |
| tokens | **73.8k** ± 0.1k | 153k ± 37k |
| wall time | **26.6 s** ± 1.8 | 45.2 s ± 4.7 |
| turns | 7 | 31–41 |
| cost / run | **$0.07** | $0.12–0.18 |
| screenshots taken | 0 | 13–18 |

What A missed:
- **The 18px off-scale gap, in all 3 runs.** A 2px spacing difference can't be
  read from a screenshot.
- **The RTL truncation, in 1 of 3 runs.**

A did find the 2px misaligned field every time. It also caught both contrast
bugs, the occlusion, the 3-line title and the wrong-end truncation.

A's one false alarm was the same in every run: the control profile card cuts
the job-title line with an ellipsis on purpose. That's arguably a judgement
call, not a clear error. The ground truth counts it as intended, and the probe
treats end-truncated prose as fine.

So B was more accurate, about half the tokens, 40% faster, and its runs were
nearly identical. A varied more (token σ ≈ 37k). The caveat above still
applies: B was tested on the testbed the CLI was tuned on.

## Next steps

1. **Run the rest of the matrix** (Haiku/Opus/Fable × A/B, 3 runs each; Sonnet
   is done). It uses Claude usage, so it needs a go-ahead. Weaker models may
   gain more from B (Haiku reading screenshots), and stronger ones may close
   the gap.
2. **Held-out testbed.** Write a second set of planted bugs *after* freezing
   the CLI, so B is tested on generalisation, not on the bugs it was tuned on.
3. **Harder testbed.** Real pages are noisy. Add a few real-world pages with
   unplanted and planted bugs, and measure how often the lint fires on
   legitimate design (centered content, optical alignment, distributed flex
   space).
4. **Scroll and state.** Probes only see the page after `load`. Add scroll
   positions (a sticky header over anchored sections) plus hover and focus
   states.
5. **Warm browser / MCP.** The CLI takes about 0.25–0.5 s per page and width
   cold. Build an MCP server only if agents loop over many probe calls in a
   session and startup shows up in wall time.
6. **Contrast precision.** Sample several glyph points per element instead of
   the first glyph, and handle `::before`/`::after` backgrounds.
