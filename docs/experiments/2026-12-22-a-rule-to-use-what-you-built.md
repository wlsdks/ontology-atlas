---
title: Told to use what they build, agents tried a double save in 4 of 4 runs instead of 1 of 9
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

# Told to use what they build, agents tried a double save in 4 of 4 runs instead of 1 of 9

## In short

In an earlier test, agents that worked on a small program kept leaving the same bug: pressing Save twice adds the
document twice. We then added a short rule to their instructions, to use a change as a person would before calling
it done. With the rule, 4 of 4 runs saved the same thing twice. Of 9 earlier runs without it, 1 did.

Seeing the bug did not mean fixing it. With the rule, 3 of 4 runs still left it, though all four reported it. We
kept the rule, since it cost little. Four runs on one small task that we wrote ourselves are thin evidence, and the
rule says "twice", which is close to this very bug.

## Why we asked

AI agents write the code of our desktop app. We had shortened the instructions of the agent that does so, and an
[earlier test](2026-12-22-effort-levels-on-opus-5-6.md) could not say whether that had cost some care. Whenever a
valid run of that test left a bug, it was the double save.

## How we tested

The rule says: before you call a change done, use it as the person would. Do the main action twice, leave and come
back, and fix or report any surprise.

An agent alone built a change to a small program. The task holds four planted bugs, which are bugs we had put in on
purpose. We ran this four times side by side, with the rule added to the shortened instructions.

We compared it with the runs of the earlier test, made on the same evening: 9 valid ones with the shortened
instructions, and 3 with the original ones. We left out three more runs with the original instructions, because a
document that they could open gave the bug away. We counted what the agents did from their transcripts. The costs of
the earlier runs differ a little from those in the earlier post, probably because that one averages only three runs
of each row.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, Claude Code 2.1.355 and
`claude-opus-5-6`, as in the earlier test. We did not read the load or the number of open sessions.

## What we found

Every run with the rule tried the double save, and every one named it in its report. Most still left it in the
program. Effort is the setting for how much work the model puts into an answer. The first step is the work up to the
point where the main session, the agent that hands out the work, answers. The middle columns count runs:

| Instructions, effort | Runs | Saved twice | Named it in the report | Left it | Cost of the first step, mean (range) |
|---|---|---|---|---|---|
| Shortened, with the rule, `medium` | 4 | 4 | 4 | 3 | $0.39 ($0.36 to $0.42) |
| Shortened, `medium` | 4 | 1 | 3 | 3 | $0.36 ($0.35 to $0.37) |
| Shortened, `high` | 5 | 0 | 3 | 5 | $0.42 ($0.37 to $0.45) |
| Original, `high` | 3 | 2 | 2 | 2 | $0.62 ($0.58 to $0.64) |

No run left another of the planted bugs.

The four runs with the rule ended in three ways. One fixed the double save. One asked the main session what to do
about it. Two listed it as found and did not change it. The spec does not say what a second save should do.

Reporting rose less clearly than testing. With the shortened instructions and no rule, 6 of 9 runs named the bug
too, and five of them had not tried it.

## What we changed

The rule went into `AGENTS.md`, the instructions for all agents that work in this repository (commit `8a6333a9dd`).
We adopted it because the agents followed it at little cost, and not because it fixes more.

## What this does not show

- It does not show that the rule finds other bugs. The word "twice" points close to the planted one.
- Four runs on one small task, which we wrote, do not show a stable effect.
- In the test the rule stood in the agent's own instructions, because the test does not load `AGENTS.md`. We did not
  measure its effect from there.
- One of the four runs with the rule saved again only after the first save had finished, which is not exactly the
  planted bug.

## Sources

- The logs and transcripts of 4 new and 12 earlier runs of `pnpm harness:bar`. They are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
