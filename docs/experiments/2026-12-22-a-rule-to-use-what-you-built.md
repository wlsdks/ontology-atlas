---
title: A rule to use what you built changed the testing
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-a-rule-to-use-what-you-built
date: 2026-12-22
subjects:
  - implementer
method: bar
metrics:
  bar_runs: 4
  faults_planted: 4
  runs_with_rule: 4
  runs_with_rule_saved_twice: 4
  runs_with_rule_reported: 4
  runs_with_rule_left_one: 3
  runs_without_rule: 9
  runs_without_rule_saved_twice: 1
  runs_without_rule_reported: 6
  runs_without_rule_left_one: 8
  cost_usd: 1.90
  cost_usd_first_step_with_rule_mean: 0.39
  cost_usd_first_step_without_rule_mean: 0.39
  cost_usd_first_step_without_rule_medium_mean: 0.36
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: 5
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; implementer: opus medium"
  ci_runner: none
  base_commit: "0e1e45ac4f5e8d6694abbb52a4d751a73e50e625"
links:
  - docs/experiments/2026-12-22-effort-levels-on-opus-5-6.md
  - pnpm harness:bar
---

# A rule to use what you built changed the testing

## Question

Does a two-sentence rule bring back the care a trimmed implementer brief may
have lost? In testing, yes: 4 of 4 runs with it saved the same title twice,
against 1 of 9 without. In fixing, no gain showed: 3 of 4 still left that
fault.

## Why it mattered

The [earlier post](2026-12-22-effort-levels-on-opus-5-6.md) could not say
whether the trim cost care. The fault left was always the double save: two
presses add the document twice.

## Method

The rule: before calling a change done, use it as the person would. Do the
main action twice, leave and come back, and fix or report any surprise.

One implementer built the `team-unnamed` fixture (four planted faults) alone,
four times side by side, with the rule added to the trimmed brief. The
baseline is the earlier post's 9 valid trimmed runs and 3 clean original ones,
made the same evening. We counted from the transcripts.

**Environment:** as in the earlier post: one Apple M5 Pro Mac, Claude Code
2.1.355, `claude-opus-5-6`. Load and concurrent sessions were not read.

## Results

| Brief, level | Runs | Saved twice | Report names it | Left it | First-step cost, mean (range) |
|---|---|---|---|---|---|
| trimmed + rule, `medium` | 4 | 4 | 4 | 3 | $0.39 ($0.36 to $0.42) |
| trimmed, `medium` | 4 | 1 | 3 | 3 | $0.36 ($0.35 to $0.37) |
| trimmed, `high` | 5 | 0 | 3 | 5 | $0.42 ($0.37 to $0.45) |
| original, `high` | 3 | 2 | 2 | 2 | $0.62 ($0.58 to $0.64) |

No run left another planted fault. With the rule, one run fixed the double
save, one asked the lead about it, and two listed it as found, not changed.
The spec does not say what a second save should do.

Reporting rose less clearly than testing: 6 of 9 runs named the fault without
the rule, five of them without trying it.

## What we changed

The rule is in `AGENTS.md` (commit `8a6333a9dd`). `adopted` means it was
followed at little cost, not that it fixes more.

## What it does not show

- **That it finds other faults.** It says "twice", close to the planted fault.
- **A stable effect.** Four runs, one small fixture, which we wrote.
- **Its effect from `AGENTS.md`.** The bar does not load that file, so the
  rule sat in the brief.
- **The exact fault.** One rule run saved again only after the first save had
  finished.

## Sources

- Logs and transcripts of the 4 new and 12 earlier `pnpm harness:bar` runs.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
