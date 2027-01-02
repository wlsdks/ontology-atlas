---
title: "Of 16 picks each, two AI agents got 9 and 8 lasting decisions right; we had asked for 10"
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

# Of 16 picks each, two AI agents got 9 and 8 lasting decisions right; we had asked for 10

## In short

When a team writes a decision down, can an AI agent tell from the text alone whether later work will come back to
it? We gave two agents the same 80 decisions from our repository and had each pick 16. One got 9 right and the other 8.
We had asked for at least 10, and a random draw would get 4.8 on average.

So no agent will pick the important decisions for us at the moment they are written. Each agent ran once. The
project's current instructions were loaded in both, and they restate some of the decisions, which probably helped.

## Why we asked

We keep a record of each decision about Ontology Atlas, a desktop app in which people and AI agents keep one map of
a codebase. There were 655 of them. A smaller memory, with only the decisions that later work comes back to, needs
somebody to choose those when they are written.

There is a group worth choosing. Counted as described below, the most cited fifth of the 655 records holds 59% of
the citations, and 155 records have none.

## How we tested

We drew 80 records at random from the 109 that were written between 19 November and 5 December 2026. The agents saw
the title and date of each, and at most the first 700 characters of the decision. We blanked out every reference to
another record. The task was to name the 16 that later work is most likely to need again.

To score the picks, we counted how many other files cite each record. Records of changes and releases and generated
files did not count. A **lasting** decision is one that at least 5 files cite, which was true of 24 of the 80.
Another 24 were cited by one file or none. We call those **little cited**.

To pass, an agent had to name at least 10 lasting decisions and at most 2 little cited ones. We wrote this down
seconds before the agents started. We had already seen the citation counts by then, but no pick.

Two agents ran once each with the same prompt. Their logs show that each opened only the file with the 80 texts.

**Environment.** Claude Code 2.1.358 at high effort on one Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS
27.2.1, on 28 December 2026 at 23:49 KST. Agent A ran `claude-opus-5-6` and agent B `claude-sonnet-5-6`. We read the
hardware and the system after the run. The load and other sessions were not recorded.

## What we found

Neither agent passed. Agent A named too few lasting decisions, and agent B failed on both counts:

| | Lasting, of 16 picks | Little cited, of 16 picks | Chance that a random draw gets at least as many lasting ones |
|---|---|---|---|
| Needed | at least 10 | at most 2 | |
| Agent A | 9 | 2 | 1.4% |
| Agent B | 8 | 3 | about 5% |
| Random draw, on average | 4.8 | 4.8 | |

Both did better than a random draw does on average. For agent B the margin is thin, since about one draw in 20 does
as well. The two are also not independent answers, because 14 of their 16 picks were the same.

Both agents found the most cited of the 80 decisions and passed over the second:

| Decision | Cited by | Picked |
|---|---|---|
| The app gets a second kind of folder, for notes about an organization instead of code (decision `4a783c06`) | 35 files | By both |
| The app ends leftover processes and removes merged working copies only when a person presses a button (decision `ed30a160`) | 32 files | By neither |

We do not know why they missed the second.

Each agent answered within 15 seconds. Each conversation ended at about 81,000 tokens, which is its final size and
not what was billed.

## What we changed

No product code changed. Atlas will not have an agent pick the lasting decisions while they are being written.

A decision could instead gain weight once later work uses it again. We have not tested that. It needs new records,
and a mark that is set before the test.

## What this does not show

- The agents did not pick blind. The project's current instructions were loaded in both, and agent A reported that
  they restate several of the decisions. On the day a decision is written, no later rule restates it yet.
- Each agent ran once. The gap between 9 and 8 says nothing about the two models.
- A citation only stands in for use. One that was made because an agent was told to cite counts too, and a decision
  that was followed without a citation does not.
- The records did not have equal time. The oldest had 39 days to be cited and the newest 23. The count did not check
  that a citing file was younger than the record.
- This was one repository with finished records. We did not try picking from raw conversations.
- The same agent set the mark, wrote the scripts and scored the picks.

## Details

### A look at early use, after the result

We did not predict this, so it is an idea to test and no result. A second script asked whether early use tells more
than the text. It counted a record as used again when it had at least two citations in dated documents more than
seven days after the decision. That was true of 34 of the 80. Because this measure differs, its figures cannot be
compared with those above.

| Choice | Records | Used again later |
|---|---|---|
| Random draw, on average | 16 | 6.8 |
| Most cited in the first seven days, ties drawn by lot | 16 | 11 on average |
| Agent A | 16 | 11 |
| Agent B | 16 | 9 |
| Picked by A and also cited in the first seven days | 11 | 9 |
| Picked by B and also cited in the first seven days | 11 | 7 |

Early use alone did no better than agent A. The two together look better, but on 11 records each.

## Sources

- The decision records at commit `d7b66dff6e`, for the texts and the citations. The two examples come from a new
  count at that commit, which gives the same 35 and 32.
- The output of the script that drew the sample: the 655 records, their spread and the 80.
- The mark, and the output of the two scoring scripts, which were run again for the first version of this post with
  the same figures. A separate recount of the 80 citation counts agreed.
- The logs of the two agents: model, effort, version, files opened, picks and tokens.

The output, the mark and the logs are not public. The scripts, the texts and the answers were in a session folder
that is removed after the work.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-28, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
