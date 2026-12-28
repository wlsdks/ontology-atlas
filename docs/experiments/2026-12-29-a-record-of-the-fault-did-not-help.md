---
title: "A record of the fault did not help find the next one"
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

# A record of the fault did not help find the next one

## Question

Does a written record of a kind of fault help an agent name the files where
that kind comes up next? This trial did not show that it does. Agents with the
record hit 8 of 18 kinds, agents without it hit 11, and the best script without
a model hit 6. The record had to reach at least 9.

## Why it mattered

Atlas was to show an agent that closes a repair the nearest kinds of fault,
with their records. That is only worth building if the record leads the agent
to more of the right places.

## Method

**Kinds.** This repository keeps pages on 23 kinds of fault that were repaired
more than once. In 18 of them a later repair could be scored.

**Input.** For each kind, both arms got the first two repairs, as diffs with
their commit messages, and the code as it stood at the second repair, without
history. One arm also got a record of at most 180 words. Other agents had
written it from those two repairs alone: the rule that was broken, why nothing
stopped it, how to recognise it, and where else it can stand.

**Task.** Name at most ten other files where the fault still stands or is most
likely to come up next.

**A hit.** At least one named file that stood there already, that neither
repair touched, and that a repair more than a day later changed.

**The mark.** At least 9 kinds with the record, at least 3 more than without
it, and at least 3 more than the script. It was corrected before any answer
existed, last from 8 to 9 kinds when a stronger script was found. That
correction was committed about 3 minutes before the first answer.

**The script.** It names the files most often changed together with those of
the first two repairs. It was the best of four variants on these same kinds.

**Runs.** Three agents wrote six records each, and three agents per arm
answered six kinds each, once. A script graded the answers.

**Environment.** Claude Code 2.1.358 with `claude-sonnet-5-6` at high effort,
on one computer. Its hardware and system were read after the run. Load and
other sessions were not recorded.

## Results

| | With the record | Without it | Script |
|---|---|---|---|
| Kinds hit, of 18 | 8 | 11 | 6 |
| Right files, of files counted | 14 of 166 | 17 of 154 | not counted |

**The mark was not met,** on any of its three parts.

Four kinds differed:

| Kind | Files that count | With | Without |
|---|---|---|---|
| checks-miss-their-program | 3 | 0 | 1 |
| git-asked-about-wrong-place | 7 | 0 | 2 |
| keyboard-place-lost | 6 | 0 | 1 |
| right-check-not-chosen | 9 | 3 | 2 |

Seven kinds tied at one or two right files in each arm, and the other seven
were hit by neither.

**This does not show harm.** Three kinds were hit only without the record and
none only with it. If the record made no difference, a split that uneven would
still come up one time in four. Why those three were missed is **unknown**.

**Seen, not predicted.** Without the record, agents hit 11 kinds against the
script's 6. Nobody predicted that, and it ran once. Whether asking an agent to
look, given two linked repairs, is worth it needs its own test.

**Cost.** The conversations ended at about 408,000 tokens for writing the
records, 692,000 without the record and 774,000 with it, summed over three
agents each. That is their final size, not what was billed; no price was read.

## What we changed

The feature is not built. The decision holds until a new trial, with its mark
fixed before the first answer, shows a gain. The spec names one: give one agent
an earlier repair of the same kind, and the other only its own repair.

## What it does not show

- **One run per arm and kind.** A small gain or a small loss would not be seen.
- **Whether finding the link helps.** Both arms were handed two repairs already
  known to be of one kind.
- **What a record adds to bare code.** Commit messages can explain the cause,
  and both arms could read them.
- **Other records.** These were short, written by one model, and one was marked
  weak by its writer.
- **Faults nobody repaired.** A named file that has the fault but was never
  repaired scores nothing.
- **Other projects or labels.** One repository, with kinds labelled by one
  agent.
- **Clean separation.** Six kinds shared one conversation, in both arms alike,
  and the project's instructions were loaded in every agent. Three of the 36
  diffs were cut at 60,000 characters.

## Sources

- The spec "Rules that grow stronger" of 2026-12-29: the mark and its
  corrections, in commits `2d273b5713`, `58836e6fe3` and `6e3c3cd9fa`.
- The history up to commit `78e9dee4dc`, on the branch of pull request #5478,
  not merged at the time: the repairs and the pages.
- The grader's output: every hit and file count. The script's output: its hits.
- The logs of the nine agents: model, effort, version and tokens.

The scripts, the answers and the records were in a session folder and are gone.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
