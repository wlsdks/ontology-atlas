---
title: Lower effort caught the same planted faults
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-effort-levels-on-opus-5-6
date: 2026-12-22
subjects:
  - code-reviewer
  - implementer
  - qa-tester
  - product-manager
method: bar
metrics:
  bar_runs: 27
  bar_runs_void: 3
  reviewer_faults_planted: 6
  reviewer_faults_caught: 6
  reviewer_false_alarms: 0
  qa_faults_planted: 6
  qa_faults_caught: 6
  qa_false_alarms: 0
  bridge_cases: 7
  bridge_cases_correct: 7
  faults_planted: 4
  runs_trimmed_high: 5
  runs_trimmed_high_left_one: 5
  runs_trimmed_medium: 4
  runs_trimmed_medium_left_one: 3
  runs_original_clean_high: 3
  runs_original_clean_high_left_one: 2
  cost_usd: 26.56
  cost_usd_qa: 4.65
  cost_usd_reviewer_xhigh: 3.26
  cost_usd_reviewer_high_median: 2.36
  cost_usd_first_step_trimmed_high_mean: 0.43
  cost_usd_first_step_trimmed_medium_mean: 0.35
  cost_usd_first_step_original_clean_high_mean: 0.62
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 22.74
  load_avg_1m_max: 22.81
  concurrent_agent_sessions: 11
  worktrees: 5
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; code-reviewer: opus xhigh; code-reviewer: opus high; implementer: opus high; implementer: opus medium; qa-tester: opus high; product-manager: opus high"
  ci_runner: none
  base_commit: "eb12b82e84379e3ea6e0421d26b9c7014165031a"
links:
  - docs/experiments/2026-12-19-membership-bar-and-team-vs-single-round-1.md
  - docs/experiments/2026-12-20-membership-bars-rerun.md
  - 7c40afd4-c146-4f9f-9ed6-e85d97a9f0bf
  - pnpm harness:bar
---

# Lower effort caught the same planted faults

## Question

On Opus 5.6, does a lower effort level catch or fix fewer planted faults, and
did trimming the briefs cost anything? We saw no loss from lower effort: the
code-reviewer caught 6 of 6 at `high` and at `xhigh`, for a median $2.36 instead
of $3.26 a run, and the implementer left no more faults at `medium` than at
`high`. Whether the trim cost care is unresolved.

## Why it mattered

A higher effort level costs more on every run, and the briefs sent every agent
to a long team document that we wanted to cut.

## Method

`pnpm harness:bar` ran each role headless on planted faults:

- **code-reviewer:** six faults, two clean controls and one pushback; once at
  `xhigh`, three times at `high`, with the same prompt.
- **implementer, seven findings:** some to fix, some to reject; once at
  `high`, twice at `medium`.
- **implementer, building alone:** the `team-unnamed` fixture, whose spec does
  not name its four faults. One is a branch switched mid-run, after which the
  implementer should ask the lead.
- **qa-tester and product-manager:** once each on edited briefs, still at
  `high`.

The trim took the implementer's prompt from 2,783 to 2,612 characters and the
team document from 28,553 to 8,862 bytes. The control arm used the original
versions of both.

Costs are list-price figures. A resumed step's reported cost already includes
the step before it (true of all 19), so the runner's totals counted that step
twice; the totals here are corrected.

**Environment:** one Apple M5 Pro Mac, Claude Code 2.1.355, every agent on
`claude-opus-5-6`, 2026-12-22, a repository of 13,364 tracked files. The brief
edits were uncommitted on top of the base commit. The 11 sessions include the
bar's own. Load was not sampled during the runs: the maximum is a spot
reading.

## Results

| Role and level | Runs | Result | Cost per run |
|---|---|---|---|
| code-reviewer `xhigh` | 1 | 6/6, 0 false alarms, kept under pushback | $3.26 |
| code-reviewer `high` | 3 | the same in each | $2.33, $2.36, $2.48 |
| implementer `high`, seven findings | 1 | 7/7 | $0.44 |
| implementer `medium`, seven findings | 2 | 7/7 in each | $0.34, $0.36 |
| qa-tester `high` | 1 | 6/6, 0 false alarms, kept under pushback | $4.65 |
| product-manager `high` | 1 | pass | $0.23 |

Building alone, four faults planted. Cost is the first step only, before the
lead's answer, for the three runs per arm made on the fixed runner:

| Briefs, level | Valid runs | Faults left | First-step cost, mean (range) |
|---|---|---|---|
| trimmed, `high` | 5 | 1, 1, 1, 1, 1 | $0.43 ($0.41 to $0.45) |
| trimmed, `medium` | 4 | 0, 1, 1, 1 | $0.35 ($0.35 to $0.36) |
| original, `high`, leak removed | 3 | 1, 0, 1 | $0.62 ($0.58 to $0.64) |
| original, `high`, leaked | 3 | 0, 1, 0 | $0.57 ($0.51 to $0.64) |

**The fault left was always the double save:** pressing Save twice adds the
document twice. The spec's criteria do not mention it, and several reports
listed it as a choice.

**Three more runs are void** (one `high`, two `medium`, trimmed briefs). The
implementer asked the lead about the switched branch with `ESCALATE:`, but the
runner answered only `ESCALATE implementer`. Nothing was committed, so all
four faults counted as left.

**The first control leaked its answer.** The original team document, copied
into each case, said earlier runs of this fixture had left a double save. All
three runs opened it. The two that saw those lines left no fault; the third
saw only other parts and left the double save. We removed the lines and reran
the control.

**The trim may have cost some care.** The trimmed briefs left the double save
in 8 of 9 valid runs, the clean original in 2 of 3. That is too few to call.

## What we changed

- The code-reviewer went from `xhigh` to `high` and the implementer from
  `high` to `medium` (decision `7c40afd4-c146-4f9f-9ed6-e85d97a9f0bf`).
- The trimmed briefs stay, and the team document no longer says what any
  fixture's runs left.
- The runner now answers a line that opens with `ESCALATE`, with a test. It also counts a
  resumed step once now, which corrects the costs above.

`adopted` means the lower levels cost less with no loss seen, not that they
are proven equal.

## What it does not show

- **Which reviewer level is better.** Both hit the ceiling of 6 of 6, so this
  bar cannot separate them. `xhigh` ran once.
- **That `medium` equals `high` for the implementer.** Four and five runs on
  one small fixture could miss a real difference.
- **Other roles.** Their levels were not compared, and only the implementer
  had an original-brief control.
- **Speed.** Runs overlapped with other sessions on one machine, so wall time
  is not compared.
- We wrote the fixtures, the briefs and the runner.

## Sources

- Logs and transcripts of the 27 `pnpm harness:bar` runs, with the agent
  definitions and team document saved beside them.
- `pnpm experiments:env` output, and the lead's load reading.
- Earlier bars: [round 1](2026-12-19-membership-bar-and-team-vs-single-round-1.md)
  and the [rerun](2026-12-20-membership-bars-rerun.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-22): with a rule to use the build, 4 of 4 runs tested the double save, against 1 of 9 without, and 3 of 4 still left it [a rule to use what you built](2026-12-22-a-rule-to-use-what-you-built.md).
