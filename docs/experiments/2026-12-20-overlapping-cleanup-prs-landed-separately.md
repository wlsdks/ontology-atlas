---
title: Landing three overlapping pull requests separately threw one out of the queue twice
doc_type: experiment
status: historical
area: formation
id: 2026-12-20-overlapping-cleanup-prs-landed-separately
date: 2026-12-20
subjects:
  - integration branch
  - pr:land
  - checks:changed worktree warning
  - brief:new
method: incident
metrics:
  prs_opened_separately: 3
  overlap_files_pair_max: 17
  overlap_files_pair_min: 6
  files_union: 286
  queue_ejections: 2
  conflicted_files_resolved: 14
  lint_fixes_after_merge: 1
  ci_runner_min_at_measurement: 157.6
  release_hold_min: 29.7
  control_overlap_files: 0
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
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus high; repo-inspector: opus high"
  ci_runner: "GitHub Actions hosted runners"
  base_commit: "9b0cc3668e1110fac341db56648e92bf882c8cb0"
verdict: inconclusive
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4731
  - https://github.com/wlsdks/ontology-atlas/pull/4736
  - https://github.com/wlsdks/ontology-atlas/pull/4738
  - https://github.com/wlsdks/ontology-atlas/pull/4734
  - https://github.com/wlsdks/ontology-atlas/pull/4725
  - docs/experiments/2026-12-20-test-each-merge-vs-test-once.md
---

# Landing three overlapping pull requests separately threw one out of the queue twice

## In short

Three AI agents cleaned up our code at the same time, and each cleanup went to `main` as its own pull request
although every two of them shared 6 to 17 files. We wanted to know what that cost. One pull request was thrown out
of the merge queue twice. It took five commits to resolve 14 conflicted files and two smaller clashes by hand, and
CI had used 157.6 minutes of machine time before two of the three landed.

A written rule already said to join such work on one branch first. We set out to follow it again, and nothing
enforced it. This was one incident, and what a joined branch would have saved is only an estimate.

## Why we asked

When several agents work in parallel on files that overlap, our rule said that their branches are joined first and
reach `main` together. In this case the rule was broken without intent. Several tools of ours were meant to notice
an overlap, so we also wanted to know why none of them had stopped it in time.

## How we tested

A helper agent that may read but not change anything measured the case on 2026-12-19 at 16:47 UTC, against `main` at
9b0cc3668e. We call it the reading agent below. It took the times from each pull request's history on GitHub and
from the log of our merge command. The machine time is the sum of the CI jobs, with skipped ones as 0. For the
conflicts it repeated each merge with `git merge-tree` and traced every conflicted file to the change it came from.

Two pull requests share a file when both changed it. The second ejection came after the measurement, and we took it
from the log of the main session, which hands out the work, and from the history of #4736.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and pnpm 10.34.9. CI ran on the hosted
runners of GitHub Actions. We measured nothing that ran on the Mac, so its load does not matter here.

## What we found

Together the three pull requests touched 286 files. Each pair had files in common, the first two the most:

| Pull request | What it cleaned up | Files shared |
|---|---|---|
| #4731 | Failures that were hidden, first part | 17 with #4736, 6 with #4738 |
| #4736 | Timers | 17 with #4731, 6 with #4738 |
| #4738 | Failures that were hidden, second part | 6 with each |

Every conflict in #4736 and #4738 came from one of the other two.

### What happened

#4736 shows the pattern. It entered the queue at 16:01. When #4731 landed, #4736 no longer fitted and was thrown out.
Nine files were resolved by hand, and it queued again. Then #4738 landed, and the same happened once more, this time over
three import lines. All times are UTC:

| Time | Event | Source |
|---|---|---|
| 15:39 | Work on the timers starts while both parts of the other cleanup are under way | Commits of #4736 |
| 15:43–15:49 | Our check warns of 17, 6 and 6 shared files, in the agents' logs | Logs of the checks |
| 15:56:52–16:30:03 | A release of the desktop app holds all merges | Release run, log of the merge command |
| 16:01:11 | #4736 enters the queue | History of #4736 |
| 16:30:34 | #4731 lands | Its history |
| 16:30:47 | #4736 is thrown out | Its history |
| 16:33:40 | #4736 resolves 9 files that #4731 had changed | ba9e6efd0 |
| before 16:41:21 | #4738 resolves 2 files, a new lint rule and a doubled import, all from #4731 | e1ab779f6, 28d4f2b89, ef7274052 |
| 16:49:29 | #4738 lands | Its history |
| 16:49:43 | #4736 is thrown out again | Its history |
| 16:50:43 | #4736 resolves 3 files, each with an import line that #4738 had changed | 9e27c5ea52 |
| 17:01:21 | #4736 lands | Its history |

#4736 took 60.2 minutes from the queue to `main`. #4731 took 52.7 minutes from being ready.

By 16:47, CI had used 157.6 minutes of machine time: 105.4 for #4731, 33.3 for #4736 and 18.9 for #4738. We did not
measure the final total.

### What the release caused

Part of the waiting had nothing to do with the overlap. The release held every merge, and one joined pull request
would have waited just as long. A change to the documents, #4734, shared no file with the others and waited through
it too. It landed 45.3 minutes after it was ready, and used 16.6 minutes of machine time.

Our measurement put the hold at 29.7 minutes. The times in the table make it 33 min 11 s. The two do not agree, and
we found no source that explains the difference.

### Two pull requests that shared no file

In the cleanup before this one, #4723 and #4725 shared no file. #4725 landed 11.5 minutes after it was ready.

### Why nothing stopped it

- The written rule had no check behind it.
- Our check did warn of the overlap, but only after the code was written. The warning stood in an agent's log, said
  `Nothing is blocked`, and advised to land the smaller change early.
- We had a tool that writes an agent's task together with the files it owns. These tasks were written by hand, so no
  such list kept the agents apart. The tool would not have compared the files with work under way either; the main
  session confirmed that by running it.
- At 9b0cc3668e, our merge command merged a pull request directly, or put it in a queue of ours where several were
  tested together. It seems to have chosen the queue for #4736 because of the overlap. It never refused a pull
  request for that reason. That it was the overlap is an inference, since the log was overwritten.
- A further tool that searches for conflicts ran only when asked. It left no output, so we infer that nobody ran it.

## What we changed

| Step | State when this was written |
|---|---|
| The main session joins overlapping work on one branch first | In use, enforced by nothing |
| A check that compares the files of a new task with the work under way before an agent starts | Not built |

We call the result undecided, since nothing had been repaired. The first step repeats a rule that had failed once,
and no later work had tested it when this was written.

## What this does not show

- This is one incident on one day. The figures are the cost of this case and no rate.
- We did not measure the other way. The reading agent estimated that one joined branch would have saved about 80 to
  180 minutes of machine time and about 20 to 30 minutes of waiting. The work on the conflicts would only have
  moved.
- A joined branch has costs of its own, which we did not measure. One failing part holds up all three, and 16.4% of
  pull requests failed in the queue, over a period that was not recorded. One review of 286 files would also have
  mixed two subjects.
- The machine time was read before two of the three landed, and it leaves out the runs on `main`.
- We did not read the agents' conversations. What the main session ran or saw is an inference.

## Sources

- The report of the reading agent of 2026-12-19, 16:47 UTC: the times, the overlap, the machine time, the hold and
  the tools. It is not public.
- The histories of #4723, #4725, #4731, #4734, #4736 and #4738.
- Commits ba9e6efd0, e1ab779f6, 28d4f2b89, ef7274052 and 9e27c5ea52.
- The main session's log of its merges, for the second ejection. It is not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it gave 29.7 minutes for the release hold without comment. Its own timeline, 15:56:52 to 16:30:03, makes 33 min 11 s. Where the 29.7 comes from is not known.
