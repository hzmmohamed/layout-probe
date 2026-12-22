# Experiment: screenshots vs probes

How the A/B experiment was run and what it found. The [README](../README.md) has the
summary.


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
  `python -m scripts.aggregate_benchmark <path-to>/experiment/runs/iteration-N --skill-name layout-probe`,
  run from the skill-creator directory, produces `benchmark.json` and
  `benchmark.md`. (`experiment/runs/` is gitignored. The committed copies are
  in `experiment/results/`.)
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
covered). The current CLI samples occlusion at glyph centres and reports 81% for
that header. Each page-level `html` overflow was merged with its innermost
culprit, as the skill says, and the `shots/` directory was empty. The JSON
output doesn't record which commands ran, so this comes from reading the
artifacts. To keep transcripts, switch the harness to `--output-format
stream-json`.

**Caveats.** The CLI was tuned on this testbed until it found exactly the
planted bugs, so B mostly measures whether the agent reads probe output
faithfully. It doesn't measure how well the probes generalise. That needs a
held-out testbed ([next steps](../README.md#status-and-next-steps)).

**First attempt was blocked** (`blocked-first-attempt.grading.json`: 0/10, 16 s,
$0.07). The skill told the agent to run `node bin/layout-probe.mjs`, a repo
path that doesn't exist in the sandbox, and the sandbox denied `ls` and shell
loops, so the agent gave up without findings. Three fixes followed: the skill
now names the `layout-probe` command, the CLI takes several pages per call, and
`TOOLS.md` lists the pages. A Haiku smoke test (`--prompt`, about $0.01)
checked the sandbox before the real rerun. For future harness changes, run a
smoke test first.

### Full matrix: 6 models × A/B × 3 runs

Per-run gradings, timings and findings are in `experiment/results/matrix/`, and
skill-creator's aggregate is in `benchmark.md`. These runs used the CLI as it
stood before the real-world work. The testbed still passes unchanged with the
current CLI, because its config turns the house rules on.

The Opus 5.6 and Sonnet 5.6 cells were added a day later, from a checkout of
the same commit (`5f5e276`), so all six models used the same CLI, skill,
prompt and pages. Claude Code itself had moved from 2.1.332 to 2.1.355; see
[the checks below](#checks-on-the-56-results). The harness doesn't set an
effort level. Pass full model IDs to the harness: an alias such as `sonnet`
moves to a new model over time.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/results-dark.svg">
  <img alt="Dot plot per model: probe-skill runs all at 10 of 10 bugs, lower tokens and wall time; screenshot runs at 7 to 10 with 1.8 to 5 times the tokens" src="img/results-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/per-bug-dark.svg">
  <img alt="Heatmap of runs that found each planted bug: screenshot-only runs before the 5.6 models mostly miss the 18px gap and often the Hebrew truncation; probe runs find all 10 in 18 of 18 runs" src="img/per-bug-light.svg">
</picture>

Each cell below is the mean over the runs that completed.

| model | setup | bugs found (per run) | false alarms | tokens | wall time | turns | screenshots | cost* |
|---|---|---|---|---|---|---|---|---|
| Haiku 5.5 | **B** probe | **10, 10, 10** | **0** | 145k | **33 s** | 10 | 0 | $0.007 |
| | A shots | 7, 8 (+1 aborted) | 1 | 381k | 72 s | 65 | 30 | $0.021 |
| Sonnet 5.5 | **B** probe | **10, 10, 10** | **0** | **74k** | **27 s** | 7 | 0 | **$0.070** |
| | A shots | 9, 9, 8 | 1 | 153k | 45 s | 35 | 15 | $0.145 |
| Sonnet 5.6 | **B** probe | **10, 10, 10** | **0** | **140k** | **47 s** | 18 | 0-6† | **$0.111** |
| | A shots | 10, 9, 10 | 1 | 350k | 87 s | 87 | 34 | $0.353 |
| Opus 5.5 | **B** probe | **10, 10, 10** | **0** | **69k** | **39 s** | 8 | 0 | **$0.151** |
| | A shots | 8, 8, 9 | 1 | 326k | 87 s | 56 | 26 | $0.558 |
| Opus 5.6 | **B** probe | **10, 10, 10** | **0** | **103k** | **40 s** | 18 | 0-6† | **$0.196** |
| | A shots | **10, 10, 10** | **0** | 183k | 76 s | 72 | 35 | $0.543 |
| Fable 5.2 | **B** probe | **10, 10, 10** | **0** | **65k** | **30 s** | 7 | 0 | **$0.305** |
| | A shots | 9, 9, 9 | 1 | 326k | 122 s | 77 | 37 | $1.442 |

\* Cost is `total_cost_usd` as reported by Claude Code for each session.

† PNG files left behind per run. The 5.6 models save them outside `shots/`,
and without a transcript this is a lower bound.

**Headline.** All 18 probe-skill runs found all 10 bugs with no false alarms,
on every model. Without the probes, no model before 5.6 did better than 9/10
in any run. Opus 5.6 scored 10/10 in all three of its screenshot-only runs, and
Sonnet 5.6 in two of three. The probe runs still used 1.8–5× fewer tokens and
finished 1.7–4× faster on every model. With the
probes, Haiku matched Fable's accuracy at about 1/40 of Fable's cost.

**What screenshots miss.** Before the 5.6 models, screenshot-only runs missed
the **18px off-scale gap** in 10 of 11 runs; only one Fable run caught it. The
5.6 models found it in 6 of 6. They did it by arithmetic: one finding reads
"42px pitch with 24px lines". So the difference is measurable from a
screenshot, but earlier models rarely measured it. The **Hebrew name cut at its
start** was missed in 6 of 11 runs before 5.6, and in 1 of 6 (Sonnet) since. The
cut is visible, but knowing which end is "wrong" depends on knowing the text
runs right to left. Screenshot runs found the 2px misaligned field, both
contrast bugs, the header occlusion and the 3-line title in all 17 runs, and
the wrong-end file names in 16 of 17.

**What changed with 5.6.** On screenshots, Opus 5.6 is more accurate than
Opus 5.5 with fewer tokens (183k against 326k) at about the same cost. Sonnet
5.6 is more accurate than Sonnet 5.5 but works much harder for it: 34
screenshots against 15, and 2.4× the cost. With the probes, both 5.6 models use
*more* than their 5.5 versions for the same 10/10: 1.5× the tokens on Opus and
1.9× on Sonnet, in 18 turns instead of 7 or 8. In the logged runs below, the
extra turns were mostly screenshots confirming what the probes had said.

**A bigger model didn't close the gap with screenshots; a newer one did.**
Fable on A takes 37 screenshots per run, about 2.5× Sonnet 5.5's 15. It scores
9/10, no better than Sonnet 5.5's best runs, and costs 10× more. Opus 5.6 does
better than Fable at about 40% of its cost. That leaves this testbed unable to
separate the two setups on accuracy for Opus 5.6; only cost and speed differ.

**The control "false alarm" is a ground-truth question.** 14 of the 17 finished
A runs, across five of the six models, flagged the same thing: the job title on the
clean profile-card control is always cut with an ellipsis, even at 1440px. The
testbed calls this intended, and the probe deliberately doesn't flag
end-truncated prose. The three Opus 5.6 runs agreed and left it alone. But five models flagging it independently suggests
it's a reasonable UX complaint. B's zero here partly reflects that the probe's
rule and the ground truth share the same opinion.

**Aborted run.** Haiku A run 1 (`without_skill-claude-haiku-5-5/run-1`) tried
`ls` first, was denied, and then stopped and asked for permission instead of
using its `screenshot` tool. It never looked at a page, so it is excluded from
the means. The other two Haiku A runs used the same sandbox without problems.

### Checks on the 5.6 results

A perfect screenshot-only score was new, so 10 more runs were made with full
transcripts (`--output-format stream-json`) on Claude Code 2.1.355. They're in
`experiment/results/controls-cc-2.1.355/` and aren't part of the matrix.

- **No leak found.** The only file the agents opened besides screenshots was
  `TOOLS.md`. Attempts to list or print `site/` were denied, and
  `answers.json` never appears. The matrix runs themselves have no
  transcripts; their recorded denials look the same.
- **Not caused by the Claude Code update.** Opus 5.5 (9, 9) and Sonnet 5.5
  (8, 9) scored as before on the new version, and missed the 18px gap in all 4
  screenshot-only runs. Opus 5.6 and Sonnet 5.6 scored 10 and 10.
- **Probe runs** scored 10/10 on all four models (1 run each).

These runs were made several at a time, so don't compare their wall times with
the matrix.

**Caveats.**
- B was tested on the testbed the CLI was tuned on.
- The testbed is small and synthetic: one component per page, and the bugs
  were planted by the same author who wrote the probes.
- Grading matches findings on file and category, so it can't tell a vague
  finding from a precise one.

**Open question for the test pages.** Most screenshot-only runs flagged a job
title that the "clean" profile card always cuts off with an ellipsis. Either
that's a real bug and the probe should catch it, or the card should be changed
so the title is clearly fine at wide widths.
