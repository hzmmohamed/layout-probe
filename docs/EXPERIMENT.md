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

### Full matrix: 4 models × A/B × 3 runs

Per-run gradings, timings and findings are in `experiment/results/matrix/`, and
skill-creator's aggregate is in `benchmark.md`. These runs used the CLI as it
stood before the real-world work. The testbed still passes unchanged with the
current CLI, because its config turns the house rules on.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/results-dark.svg">
  <img alt="Dot plot per model: probe-skill runs all at 10 of 10 bugs, lower tokens and wall time; screenshot runs at 7 to 9 with 2 to 5 times the tokens" src="img/results-light.svg">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/per-bug-dark.svg">
  <img alt="Heatmap of runs that found each planted bug: screenshot-only runs mostly miss the 18px gap and often the Hebrew truncation; probe runs find all 10 in 12 of 12 runs" src="img/per-bug-light.svg">
</picture>

Each cell below is the mean over the runs that completed.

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

**What screenshots miss.** Screenshot-only runs missed the **18px
off-scale gap** in 10 of 11 runs; only one Fable run caught it. A 2px spacing
difference is invisible at screenshot resolution. The **Hebrew name cut at its
start** was missed in 6 of 11 runs. The cut is visible, but knowing which end
is "wrong" depends on knowing the text runs right to left. Screenshot runs
found the 2px misaligned field, both contrast bugs, the header occlusion and
the 3-line title in every run, and the wrong-end file names in 10 of 11.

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

**Open question for the test pages.** Every screenshot-only run flagged a job
title that the "clean" profile card always cuts off with an ellipsis. Either
that's a real bug and the probe should catch it, or the card should be changed
so the title is clearly fine at wide widths.
