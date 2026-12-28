---
title: "Agents fell short at picking lasting decisions"
doc_type: experiment
status: historical
area: product
id: 2026-12-28-agents-pick-lasting-decisions
date: 2026-12-28
subjects:
  - picking core decisions from their text
  - a project memory that keeps only the core
method: trial
metrics:
  records_shown: 80
  records_core: 24
  picks_per_agent: 16
  runs_per_arm: 1
  core_picked_pass_mark: 10
  core_picked_opus: 9
  core_picked_sonnet: 8
  core_picked_random_expected: 4.8
  little_cited_picked_limit: 2
  little_cited_picked_opus: 2
  little_cited_picked_sonnet: 3
  tokens_k_pickers: 162.0
verdict: rejected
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
  node: none
  pnpm: none
  rustc: none
  models: "lead: claude-opus-5-6 high; picker-a: claude-opus-5-6 high; picker-b: claude-sonnet-5-6 high"
  ci_runner: none
  base_commit: "d7b66dff6ed13f5c605da5d75e479c34e366fb3f"
links:
  - docs/experiments/2026-12-29-a-record-of-the-fault-did-not-help.md
---

# Agents fell short at picking lasting decisions

## Question

Can an agent tell, from the text of a decision alone, which decisions later
work will come back to? Not well enough here. Of 16 picks each, one agent got 9
right and the other 8. The mark was 10; an even draw expects 4.8.

## Why it mattered

A project memory that keeps only the core needs someone to pick that core when
it is written. A core does exist here: the most cited fifth of 655 decision
records holds 59% of the citations counted as below, and 155 have none.

## Method

**Input.** 80 decision records, drawn at random from the 109 dated 2026-11-19
to 2026-12-05. The agents saw each one's title, with its date, and at most the
first 700 characters of its decision. References to other records were blanked.

**Core.** A record that at least 5 other files cite: 24 of the 80. Change and
release records and generated files were not counted as citing. Another 24 were
cited by one file or none; the post calls these little cited.

**Task.** Name the 16 that later work is most likely to need again.

**The mark.** At least 10 core records, and at most 2 little cited ones. It was
written down seconds before the agents started, after the citation counts had
been seen but before any pick.

**Runs.** Two agents, once each, with the same prompt. Their logs show that
each opened only the file with the 80 texts.

**Environment.** Claude Code 2.1.358 at high effort, on one computer, on
2026-12-28 at 23:49 KST. Agent A ran `claude-opus-5-6`, agent B
`claude-sonnet-5-6`. Hardware and system were read after the run. Load and
other sessions were not recorded.

## Results

| | Core, of 16 | Little cited, of 16 | Even draw does as well on core |
|---|---|---|---|
| Mark | at least 10 | at most 2 | |
| Agent A | 9 | 2 | 1.4% |
| Agent B | 8 | 3 | about 5% |
| Even draw, expected | 4.8 | 4.8 | |

**Neither agent met the mark.** A missed on core records, B on both parts.

**Both did better than an even draw expects.** For B the margin is thin: about
one draw in 20 does as well.

**The agents mostly agreed.** 14 of their 16 picks were the same, so they are
not two independent answers.

**Both missed a big one.** They picked the most cited of the 80, with 35 citing
files, but not the second, with 32. Why is **unknown**.

**Cost.** Each agent answered within 15 seconds, and its conversation ended at
about 81,000 tokens. That is final size, not what was billed.

### Found afterwards, on the same data

This was not predicted and is a lead to test, not a result.

A second script asked whether early use tells more than the text. Its yardstick
was different, so its figures do not compare with the table above: at least two
citations in dated documents more than seven days after the decision. 34 of the
80 records had them.

| Choice | Records | Used again later |
|---|---|---|
| Even draw, expected | 16 | 6.8 |
| Most cited in the first seven days, ties drawn by lot | 16 | 11 on average |
| Agent A's picks | 16 | 11 |
| Agent B's picks | 16 | 9 |
| A's picks also cited in the first seven days | 11 | 9 |
| B's picks also cited in the first seven days | 11 | 7 |

Early use alone did no better than agent A. The two together look better, but
on 11 records each.

## What we changed

No product code. Atlas will not have an agent pick the core at the moment of
writing. Letting a decision rise once it is used again is untested; that needs
new records and a mark fixed first.

## What it does not show

- **A blind pick.** The project's current instructions were loaded in both
  agents, and agent A reported that they restate several of the decisions. On
  the day a decision is written, no later rule restates it yet. This probably
  helped both.
- **Variance.** One run per agent. The gap between 9 and 8 says nothing about
  the models.
- **Real use.** A citation stands in for use. One made because an agent was told
  to cite counts too; a record followed without a citation does not.
- **Equal time.** The oldest records had 39 days to be cited, the newest 23. The
  main count did not check that a citing file was younger than the record.
- **Other material.** One repository, with finished records. Picking from raw
  conversation was not tried.
- **An outside check.** The same agent set the mark, wrote the scripts and
  scored the picks.

## Sources

- The decision records at commit `d7b66dff6e`: the texts and the citations.
- The output of the drawing script, in the lead's log: the 655 records, their
  spread and the sample.
- The mark, and the output of the two scoring scripts, run again for this post
  with the same figures. A separate recount of the 80 citation counts agreed.
- The logs of the two agents: model, effort, version, files opened, picks and
  tokens.

The scripts, the texts and the answers were in a session folder that is removed
after the work.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
