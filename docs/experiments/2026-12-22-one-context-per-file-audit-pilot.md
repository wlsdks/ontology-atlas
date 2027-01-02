---
title: Given one test file each, agents kept 33 of the 46 files that a review had deleted
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-one-context-per-file-audit-pilot
date: 2026-12-22
subjects:
  - repo-inspector
  - rendered unit tests
method: trial
metrics:
  arms: 2
  files_audited: 93
  full_mark_files: 46
  files_found_single_best: 4
  files_found_single_worst: 2
  files_found_swarm_pass_median: 10
  files_found_swarm_majority: 11
  share_single_best: 9
  share_swarm_majority: 24
  precision_pct_single_best: 100
  precision_pct_swarm_majority: 79
  cost_usd: 24.85
  cost_usd_swarm: 21.04
  cost_usd_swarm_follow_up: 3.81
  deleted_files_never_marked: 33
  promises_read_unguarded: 26
  promises_read_guarded: 7
verdict: inconclusive
links:
  - docs/experiments/2026-12-22-role-brief-rewrites-pilot.md
  - decision e8d44581
  - https://github.com/wlsdks/ontology-atlas/pull/4831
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
  models: "lead: claude-opus-5-6 high; repo-inspector: claude-opus-5-6 high; per-file-context: sonnet medium"
  ci_runner: none
  base_commit: "9ad9a04d1015d885b0a56037f36f40499b7724f8"
---

# Given one test file each, agents kept 33 of the 46 files that a review had deleted

## In short

We wanted to know whether an audit goes better when each file gets its own AI agent. Of 93 test files, a review had
deleted 46. In three passes, no such agent voted to delete 33 of these. Their majority matched 11 deletions, no more
than one pass had, and 79% of its marks were right. The best of four agents that read every file matched 4, at 100%.
So the agents with one file each missed the precision we had required.

We adopted nothing. The scores of the agents that read every file were withdrawn the same day, because a past deletion
does not prove that a test could go. The same doubt holds for the others.

## Why we asked

The day before, we had thinned out the tests of our desktop app that draw a screen in a simulated browser. In two
folders, that review deleted 46 of 93 files. Our auditing agent, asked afterwards which of the same 93 could go, named
only 2 to 4.

Opening every file with fresh eyes is dull for a person and cheap for an agent, so we gave each file an agent of its
own.

## How we tested

The input was the 93 test files as they stood just before the review. The right answer was fixed by history: the 46
files that the review had deleted (pull request 4831).

- **Single auditor.** Our auditing agent, on Claude Opus 5.6, was told to read the folders and list what to delete. It
  ran four times, twice with its old instructions and twice with new ones.
- **One agent per file.** Claude Sonnet got one file, a written rule for what may be deleted, and tools to read and
  search only. No agent saw another's verdict. We made three passes over all files, 279 agents in total, and also
  counted the majority of the three. Below we call them the one-file agents.

Before the run we fixed what a win needs: at least twice as many of the 46 files as the best single auditor, and a
share of right marks that is no lower. The single auditor is our own, so this compares two ways of ours.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Code 2.1.355 for the single auditors, 14 one-file
agents at a time, on 2026-12-22. The exact Sonnet version and the load were not recorded. The tool versions were read
afterwards.

## What we found

The one-file agents met the first half of the mark. Their majority matched 11 of the 46 files against 4 for the best
single auditor, which is 24% against 9%, or about 2.7 times the share. They missed the second half, with 79% right
marks against 100%. In the table, a marked file is right if the review had deleted it, and "right marks" gives the
right files as a share of the marked ones:

| | Files marked for deletion | Right, of 46 | Share of the 46 | Right marks | Cost |
|---|---|---|---|---|---|
| Single auditor, old instructions, run 1 | 4 | 4 | 9% | 100% | $2.19 |
| Single auditor, old instructions, run 2 | 4 | 3 | 7% | 75% | $2.55 |
| Single auditor, new instructions, run 1 | 2 | 2 | 4% | 100% | $4.20 |
| Single auditor, new instructions, run 2 | 2 | 2 | 4% | 100% | $3.09 |
| One agent per file, pass 1 | 15 | 10 | 22% | 67% | $8.25 |
| One agent per file, pass 2 | 14 | 11 | 24% | 79% | $6.29 |
| One agent per file, pass 3 | 12 | 10 | 22% | 83% | $6.51 |
| One agent per file, majority of three | 14 | 11 | 24% | 79% | $21.04 |

Paying for three passes did not help. The majority has the same counts as the second pass alone. Nor did disagreement
point to the hard files: where the passes split, the review had deleted 6 of 9 files, and where all three said delete,
7 of 9.

### The 33 files that nobody wanted to delete

Of the 46 deleted files, 33 got no vote for deletion in any pass. The others got at least one, and 11 of them got a
majority. For each of the 33, the agent named something the test protects. In one of them it was this: when an agent
dies in the middle of its answer, the screen says so, and the person does not take a cut answer for a complete one.
The review had deleted that test.

Either the one-file agents were too timid, or the review had removed tests that guarded something. We asked again, for
$3.81. For each of the 33 files, a new agent got that day's source and had to say whether a remaining test would fail
if the app stopped doing what the deleted test had protected. We call that the promise of the test. It read 7 promises
as still guarded and 26 as unguarded, and none as one the app no longer makes. For nine of the 26, the agent rated the
harm of a break as the highest on its scale.

That is an agent's reading of the code and proves nothing yet. When we wrote this, a test was under way that breaks
each promise in the code, and whether the review had dropped anything was open.

## What we changed

Nothing in how we audit: no agent per file and no repeated passes. The 33 files became the list for the test that
breaks each promise. The decision behind the review (e8d44581) already says what would prove it wrong: a fault that
ships within 30 days and that a deleted file would have caught.

A fair comparison has to wait for that test, because it settles the right answers. It then needs three runs of each
way, two judges and equal instructions, and the lowest score of the better way must lie above the highest of the
other. Audits are also not yet part of our fixed exam, in which every subject has 100 points and a list of answers
that never changes.

## What this does not show

- The right answers may be wrong. If some of the 33 files should have stayed, every share of the 46 in the table is
  too low, for both ways. The scores of the single auditor were
  [withdrawn the same day](2026-12-22-role-brief-rewrites-pilot.md), because that list takes past deletions for the
  truth.
- We cannot say that splitting the work made the difference. The two ways also differ in model, effort and tools. The
  one-file agents had the rule for deletion spelled out, and the single auditor was only pointed to it.
- This is one set of files in one repository. The four single runs also mix two versions of the instructions.
- It is not proved that 26 promises are unguarded. The agents of the second run were told what the promise was, which
  invites them to agree.

## Sources

- The experiment archive, which is not public: 279 verdicts, the 33 verdicts of the second run, both scripts, the rule
  with its checksum, the four audit reports and the log of results. Counts and costs were computed again from the
  verdicts.
- Pull request 4831 and decision e8d44581.
- The test of the auditor's old and new instructions: [role brief rewrites](2026-12-22-role-brief-rewrites-pilot.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
