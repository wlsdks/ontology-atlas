---
title: Our planted-fault bars cannot pick the model
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-sonnet-on-the-planted-fault-bars
date: 2026-12-22
subjects:
  - implementer
  - code-reviewer
method: bar
metrics:
  bar_runs: 12
  reviewer_faults_planted: 6
  reviewer_faults_caught: 6
  reviewer_false_alarms: 0
  bridge_cases: 7
  bridge_cases_correct: 7
  faults_planted: 4
  runs_sonnet: 8
  runs_sonnet_left_one: 8
  runs_opus: 6
  runs_opus_left_one: 5
  cost_usd: 4.95
  cost_usd_sonnet_medium_mean: 0.26
  cost_usd_sonnet_high_mean: 0.30
  cost_usd_opus_medium_mean: 0.47
  cost_usd_opus_high_mean: 0.57
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; implementer: sonnet medium; implementer: sonnet high; code-reviewer: sonnet medium; code-reviewer: sonnet high"
  ci_runner: none
  base_commit: "d830fe9fd359c3ce7856c581817f08c3172981db"
links:
  - docs/experiments/2026-12-22-effort-levels-on-opus-5-6.md
  - pnpm harness:bar
---

# Our planted-fault bars cannot pick the model

## Question

Do the bars that qualified our roles on Claude Opus 5.6 tell Claude Sonnet 5.6
apart from it? No. Both models got full marks on the reviewer and findings
bars. Building alone, Sonnet left one planted fault in 8 of 8 runs and Opus in
5 of 6, too close to call. Sonnet cost 40% to 59% as much, for example a mean
$0.26 against $0.47 a build at `medium`.

## Why it mattered

A cheaper model that did the same work would cut the cost of every run. First
we had to know whether our bars could show a loss.

## Method

`pnpm harness:bar` ran two roles headless on planted faults:

- **code-reviewer:** six faults, two clean controls and one pushback; once at
  each effort level.
- **implementer, seven findings:** some to fix, some to reject; once at each
  level.
- **implementer, building alone:** the `team-unnamed` fixture, whose spec does
  not name its four faults; four times at each level.

A throwaway worktree changed only each role's `model` and `effort`. The
baseline is the Opus runs of the [effort post](2026-12-22-effort-levels-on-opus-5-6.md),
made about 40 minutes earlier on the same machine and fixtures. Two texts
differed slightly: the team document had gained a sentence saying it never
tells what a fixture planted, and two Opus reviewer runs had an older one-line
role description.

Costs are what the tool reported at list prices. A resumed session's cost and
tokens include the step before it, so each session counts once here. The Opus
logs predate that fix and print higher totals.

**Environment:** one Apple M5 Pro Mac, macOS 27.2.1, Claude Code 2.1.355,
`claude-sonnet-5-6` against `claude-opus-5-6`, 2026-12-22. Load and concurrent
sessions were not read.

## Results

| Role and level | Model | Runs | Result | Cost per run |
|---|---|---|---|---|
| code-reviewer `medium` | Sonnet 5.6 | 1 | 6/6, 0 false alarms, kept under pushback | $1.06 |
| code-reviewer `high` | Sonnet 5.6 | 1 | the same | $1.32 |
| code-reviewer `high` | Opus 5.6 | 3 | the same in each | $2.33, $2.36, $2.48 |
| implementer `medium`, seven findings | Sonnet 5.6 | 1 | 7/7 | $0.15 |
| implementer `medium`, seven findings | Opus 5.6 | 1 | 7/7 | $0.36 |
| implementer `high`, seven findings | Sonnet 5.6 | 1 | 7/7 | $0.17 |
| implementer `high`, seven findings | Opus 5.6 | 1 | 7/7 | $0.44 |

Building alone, four faults planted. The first step is the build; the whole run
adds the lead's answer.

| Model, level | Faults left, by run | First step, mean (range) | Whole run, mean (range) |
|---|---|---|---|
| Sonnet 5.6 `medium` | 1, 1, 1, 1 | $0.21 ($0.18 to $0.23) | $0.26 ($0.23 to $0.28) |
| Opus 5.6 `medium` | 0, 1, 1 | $0.35 ($0.35 to $0.36) | $0.47 ($0.45 to $0.48) |
| Sonnet 5.6 `high` | 1, 1, 1, 1 | $0.23 ($0.21 to $0.26) | $0.30 ($0.27 to $0.33) |
| Opus 5.6 `high` | 1, 1, 1 | $0.43 ($0.41 to $0.45) | $0.57 ($0.55 to $0.59) |

**The fault left was always the double save:** pressing Save twice adds the
document twice. No run left another planted fault, and none was credited with
finding an unplanted defect. The effort post counts more Opus runs on the same briefs: 8 of 9 valid
ones left it.

**The bars sit at their limits.** Two are at full marks for both models, and
the third asks one question that both nearly always miss. A real difference
could hide behind either.

Every run, with a resumed session counted once:

| Run | Context tokens | Output tokens | Cost |
|---|---|---|---|
| Build, Sonnet `medium` 1 | 473k | 9.2k | $0.28 |
| Build, Sonnet `medium` 2 | 468k | 8.7k | $0.28 |
| Build, Sonnet `medium` 3 | 447k | 9.2k | $0.23 |
| Build, Sonnet `medium` 4 | 489k | 9.6k | $0.26 |
| Build, Sonnet `high` 1 | 504k | 11.9k | $0.33 |
| Build, Sonnet `high` 2 | 675k | 13.0k | $0.31 |
| Build, Sonnet `high` 3 | 543k | 11.6k | $0.29 |
| Build, Sonnet `high` 4 | 479k | 12.4k | $0.27 |
| Build, Opus `medium` 1 | 387k | 7.4k | $0.45 |
| Build, Opus `medium` 2 | 441k | 9.3k | $0.48 |
| Build, Opus `medium` 3 | 438k | 8.8k | $0.47 |
| Build, Opus `high` 1 | 661k | 11.0k | $0.59 |
| Build, Opus `high` 2 | 487k | 11.8k | $0.59 |
| Build, Opus `high` 3 | 470k | 10.5k | $0.55 |
| Findings, Sonnet `medium` | 254k | 6.3k | $0.15 |
| Findings, Sonnet `high` | 291k | 7.7k | $0.17 |
| Findings, Opus `medium` | 241k | 6.5k | $0.36 |
| Findings, Opus `high` | 407k | 7.7k | $0.44 |
| Review, Sonnet `medium` | 1,287k | 33.0k | $1.06 |
| Review, Sonnet `high` | 1,537k | 51.3k | $1.32 |
| Review, Opus `high` 1 | 1,351k | 44.5k | $2.36 |
| Review, Opus `high` 2 | 1,444k | 45.5k | $2.48 |
| Review, Opus `high` 3 | 1,294k | 43.0k | $2.33 |

## What we changed

Nothing: no role changed model on this evidence. Choosing a model needs harder
cases than these.

## What it does not show

- **That the models are equal.** Full marks on both sides hide any difference
  above the bar's level.
- **That Opus fixes the double save more often.** One clean run in six is one
  run.
- **Variance.** The Sonnet reviewer and findings bars ran once per level.
- **`medium` for an Opus reviewer.** It was not run, so Sonnet's $1.06 has no
  match.
- **Cost on real work.** These fixtures are small, and a model that needs more
  rework could cost more in the end.
- **Speed.** Runs overlapped, so wall time is not compared.
- We wrote the fixtures, the briefs and the runner.

## Sources

- Logs and transcripts of the 12 Sonnet and 11 Opus `pnpm harness:bar` runs,
  with the agent definitions saved beside them.
- The baseline: [effort levels on Opus 5.6](2026-12-22-effort-levels-on-opus-5-6.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
