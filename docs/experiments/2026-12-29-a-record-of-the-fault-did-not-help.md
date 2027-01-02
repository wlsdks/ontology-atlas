---
title: "Given a record of a past bug, agents found the next one in 8 of 18 cases; without it, 11"
doc_type: experiment
status: historical
area: product
id: 2026-12-29-a-record-of-the-fault-did-not-help
date: 2026-12-29
subjects:
  - records of a kind of fault
  - naming the files a fault comes back in
method: trial
metrics:
  kinds_scored: 18
  runs_per_arm: 1
  kinds_hit_with_record: 8
  kinds_hit_without_record: 11
  kinds_hit_script: 6
  kinds_hit_pass_mark: 9
  right_files_with_record: 14
  right_files_without_record: 17
  files_named_with_record: 166
  files_named_without_record: 154
  tokens_k_record_writers: 407.5
  tokens_k_without_record: 692.3
  tokens_k_with_record: 773.7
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
  models: "lead: claude-opus-5-6 high; record-writer: claude-sonnet-5-6 high; searcher: claude-sonnet-5-6 high"
  ci_runner: none
  base_commit: "78e9dee4dc971e70b9fe42e037c8997fa003b352"
links:
  - docs/specs/2026-12-29-rules-that-grow-stronger.md
  - "#5478"
---

# Given a record of a past bug, agents found the next one in 8 of 18 cases; without it, 11

## In short

Some kinds of bug come back. We wanted to know whether a short written record of such a kind helps an AI agent name
the files where it comes up next. This trial did not show that it does. Agents with the record were right for 8 of
18 kinds of bug, and agents without it for 11. A plain script was right for 6. The record had to reach at least 9.

We did not build the feature that depended on it. Each agent answered once per kind, so a small gain or a small loss
would not have shown, and the trial does not prove that a record does harm.

## Why we asked

An agent has just finished a repair. At that moment our app, Ontology Atlas, was to show it the nearest kinds of
past bug, each with its record. That is only worth building if the record leads the agent to more of the right
places.

## How we tested

This repository keeps a page on each of 23 kinds of bug that were repaired more than once. For 18 of them, a later
repair existed that we could score against.

For each kind, every agent got the first two repairs, as changes with their commit messages, and the code as it
stood at the second repair, without its later history. Half of the agents also got a record of at most 180 words.
Other agents had written it from those two repairs alone. It said which rule was broken, why nothing stopped it, how
to recognise it and where else it can stand.

The task was to name at most ten other files where the bug still stands or is most likely to come up next. A kind
counted as **found** when at least one named file was right. A right file already stood there, neither repair had
touched it, and a repair more than a day later changed it.

We also compared with a script that uses no model. It names the files that were most often changed together with
those of the first two repairs.

The record had to meet three conditions: at least 9 kinds found, at least 3 more than without it, and at least 3
more than the script. This was fixed before any answer existed ("Details").

Three agents wrote six records each. Three agents with the record and three without it answered six kinds each,
once. A script scored the answers.

**Environment.** Claude Code 2.1.358 with `claude-sonnet-5-6` at high effort, on one Mac with an Apple M5 Pro (18
cores, 48 GB) and macOS 27.2.1. We read the hardware and the system after the run. The load and other sessions were
not recorded.

## What we found

The record met none of the three conditions. The second row sets the right files against all the files that were
counted for that group:

| | With the record | Without it | Script |
|---|---|---|---|
| Kinds found, of 18 | 8 | 11 | 6 |
| Right files, of files counted | 14 of 166 | 17 of 154 | not counted |

An agent could name up to ten files for a kind. Why the two groups have 166 and 154 files, and which named files
were left out of the count, if any, was not recorded.

The two groups differed on four kinds. Three were found only without the record, and none only with it. The first
column of figures says how many files would have been right:

| Kind of bug | Files that would be right | Named with the record | Named without it |
|---|---|---|---|
| A check fails with nothing broken, because the program or built site it needs is missing | 3 | 0 | 1 |
| The app asks Git® about the wrong folder or branch | 7 | 0 | 2 |
| After a press, the keyboard loses its place on the screen | 6 | 0 | 1 |
| A change is merged because the check that would catch it was not chosen | 9 | 3 | 2 |

Take the second row. Both groups saw the same two repairs of it. Seven other files counted as right. The agent
without the record named two of them, and the agent with it named none. We do not know why the record went with a
miss in these three kinds.

Seven kinds tied, with one or two right files on each side. The other seven were found by neither.

This is no proof of harm. If the record made no difference at all, a split as uneven as three to none would still
come up one time in four.

One result we had not predicted. Agents without the record found 11 kinds and the script found 6. It ran once.
Whether it is worth simply asking an agent to look, given two linked repairs, needs a test of its own.

## What we changed

The feature is not built. That holds until a new trial, with its mark set before the first answer, shows a gain. The
plan names one such trial: one agent gets an earlier repair of the same kind, and the other gets only its own
repair.

## What this does not show

- Each kind was answered once with the record and once without it.
- Both groups were handed two repairs already known to be of one kind. Whether finding that link helps was not
  tested.
- Commit messages can explain a cause, and both groups could read them. So we do not know what a record adds to bare
  code.
- The records were short and written by one model. Its writer marked one of them as weak.
- A named file that has the bug but was never repaired counts as wrong.
- This was one repository, and one agent had sorted the bugs into kinds.
- Six kinds shared one conversation, in both groups alike, and the project's instructions were loaded in every
  agent.
- Three of the 36 changes that the agents got were cut off at 60,000 characters.

## Details

We corrected the mark more than once before the trial. The last correction raised it from 8 to 9 kinds, because we
had found a stronger script. It was committed about 3 minutes before the first answer. That script was the best of
four variants on these same 18 kinds.

The conversations ended at about 408,000 tokens for writing the records, 692,000 without the record and 774,000 with
it, each summed over three agents. That is their final size and not what was billed. We did not read a price.

## Sources

- The plan "Rules that grow stronger" of 29 December 2026: the mark and its corrections, in commits `2d273b5713`,
  `58836e6fe3` and `6e3c3cd9fa`.
- The history up to commit `78e9dee4dc`, on the branch of #5478, which was not merged at the time: the repairs and
  the pages on the kinds of bug.
- The output of the scoring script, with every hit and file count, and the output of the script without a model.
- The logs of the nine agents: model, effort, version and tokens.

The output and the logs are not public. The scripts, the answers and the records were in a session folder and are
gone.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-29, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
