---
title: "Landing 19 branches as one took 239 minutes: 11 to join most, 91 to repair and test"
doc_type: experiment
status: historical
area: formation
id: 2026-12-24-nineteen-branches-in-one-landing
date: 2026-12-24
subjects:
  - integration branch
  - pr:land
  - Checks
method: trial
metrics:
  runs: 1
  parts_joined: 19
  commits_landed: 340
  files_changed: 1460
  wall_min: 239
  opened_to_main_min: 217
  join_min: 11
  repair_and_ci_min: 91
  catch_up_with_main_min: 61
  landing_queue_min: 77
  min_after_last_repair: 130
  pushes: 7
  conflicted_files_own_parts: 9
  conflicted_files_from_main: 9
  ci_red_causes: 6
  ci_red_causes_one_part_alone: 3
  ci_machine_h_trial: 10.7
  ci_machine_h_one_by_one_est: 12.9
  own_requests_closed_with_it: 9
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: claude-opus-5-6 unrecorded; repairer: claude-opus-5-6 unrecorded"
  ci_runner: "GitHub-hosted ubuntu-latest, windows-2022, macos-15"
  base_commit: "2f397492aab271e756a5e230ded55b7a49fefc82"
verdict: inconclusive
links:
  - "PR #5050"
  - "PR #5079"
  - "PR #5077"
  - "PR #4981"
  - docs/improvements/ways-of-working/parallel-work-joins-in-one-branch.md
  - docs/engineering/verification-techniques.md
---

# Landing 19 branches as one took 239 minutes: 11 to join most, 91 to repair and test

## In short

AI agents had finished a pile of branches for us. We wanted to know whether it is faster to join them all, check once
and repair what turns red, than to land each one alone. One trial did not settle it. The 19 branches reached `main` in
239 minutes. Joining most of them took 11 minutes. Repairs and their test runs, during which the last branches were
joined, took 91. The other 138 went into catching up with `main`, which kept moving, and into the queue for landing.

Our limit of four branches in one pull request is unchanged, and the maintainer decides whether it stays. We never
landed the same 19 one by one, so their time is unknown.

## Why we asked

This repository is worked on by many AI agents at once, and each finishes a branch of its own. Our rule lets at most
four branches join in one pull request. On the morning of the trial we had opened ten pull requests in 33 minutes, and
only three of them landed.

We wrote down beforehand what spoke against joining everything. A red check would hide the branch that caused it.
Every branch would wait for the slowest repair. And `main` would move in the meantime.

## How we tested

The main session, the agent that talks with the person and hands out work, ran one trial. It started from `main` and
merged each branch with `git merge --no-ff`, the largest first. Where both sides had only added lines to a list, a
script kept both. Every other conflict was settled by reading it.

Then it checked the types, pushed, and opened one pull request (#5050). A single agent repaired every red result
there. The pull request landed through the same queue as any other. That queue tests waiting pull requests together,
in a batch.

Afterwards we replayed each merge from its commits, and counted each job in CI, the checks on GitHub's machines, once.

**Environment.** 24 December 2026, all times Korean (UTC+9). The agents ran on `claude-opus-5-6`, at an effort that
was not recorded. Locally a Mac with an Apple M5 Pro (18 cores, 64 GB), macOS 27.3, Git® and Rust 1.100.1; CI on
GitHub-hosted Linux, Windows and macOS machines. The load was not recorded.

## What we found

### Catching up with `main` and the queue took 138 of the 239 minutes

The whole trial, from the first merge to `main`:

| From | Minutes | What happened |
|---|---|---|
| 11:01 | 11 | 16 merges |
| 11:12 | 11 | Repairs before the pull request was opened |
| 11:23 | 61 | First CI run, its repairs, the last branches taken in |
| 12:24 | 19 | Second CI run, one repair |
| 12:42 | 61 | Four pushes that took in what others had landed; the last repair at 12:50 |
| 13:43 | 77 | In the queue: 17 minutes in a batch that was given up, then 60 in the next |

The minutes are rounded. The title counts the first row as joining and the next three as repair.

Keeping up with `main` shows in the record of pushes. Six pushes followed the first. Of the five after 12:36, four
took in landings from another computer, and two did nothing else. Those merges had conflicts in 9 files. Our own 19
branches had conflicted with each other in 9 files too.

The 77 minutes in the queue have a known cause too. The first batch was closed because the one before it was red. That
earlier batch held a pull request about search, not part of this trial, that had broken a rule. The second batch was green by 14:26
except for one test on a Mac. That job lost its machine twice and ended at 15:00.

### What we had feared, and what came of it

A red check did not hide its branch, for every cause was traced. Six things were red, each with its own cause. Three
of these causes lay in one branch alone. None of those three branches had ever had a CI run:

| What was red | Where it came from | Could we have seen it before joining? |
|---|---|---|
| The check for unused code | One branch | Yes, that branch alone gives the same ten findings |
| 17 cases of one test file | The clock in one branch | Likely |
| On Windows, a cloned repository without a name for the committer | One branch | Yes |
| A message that no code reads | Two branches together | No |
| A test that replaces a shared module | A branch and a newer rule on `main` | Only with that `main` |
| The program that agents connect to, over its limit of 20 MiB | A month of growth; `main` showed 20.0 | Partly |

Everything did wait, but more for `main` and the queue than for a repair. Nine of our other pull requests closed at
the moment when this one landed, because it held their branches.

### Against other landings

The middle columns give medians, with the range in brackets where we have it:

| | The trial | Three landed that morning | 15 earlier ones that joined over ten branches |
|---|---|---|---|
| Files | 1,460 | 12 | 341 |
| Opened to `main`, minutes | 217 | 28 (7 to 34) | 58 (17 to 429) |
| First commit to `main`, hours | 40.4 | 1.0 (0.7 to 3.5) | 6.9 |
| CI machine hours | 10.7 | 2.4 in all | not counted |

The trial was slower than the median in both groups, but size alone does not explain its 217 minutes. The earlier
landing nearest in size, with 38 branches and 1,793 files, took 78. So did a pull request of four files that day
(#5052), which waited for a Mac as well. The three of that morning needed no Mac.

Machine time shows no clear difference. The trial used 10.7 machine hours. One run for each branch would have cost
about 12.9, which is an estimate. Before they were joined, the branches had already used 5.4.

## What we changed

Nothing in the rule, which is for the maintainer to decide. In favour of joining, most conflicts between branches,
which nobody would have seen against `main`, were settled in the first 11 minutes, and there was one list of failures.
Against it, small finished work waited four hours, and a change of 1,460 files kept meeting what others landed.

Three habits came out of the day, and nothing enforces them:

- Take in `main`, or a batch that is certain to land. We once merged a batch that was then rebuilt, and lost our place
  in the queue.
- Settle a conflict line by line, never by taking a whole file. One such merge dropped our new tests, and only the
  compiler noticed.
- A skipped run is not a pass. Three of our pushes had no run at all.

## What this does not show

- This is one trial, so it has no spread, and the agent that ran it also kept the notes.
- We do not know how long the same branches would have taken one by one.
- The disk was full from 13:05 to 13:32. CI ran on, and we cannot say what it cost.
- Several branches had not been checked before they were joined, so this says little about joining checked ones.
- We do not know yet what reached `main` broken. We watch for it until 31 December 2026.

## Details

**How the pull request grew.** It opened with 1,135 files and later took in #5032, from another computer. In all, 340
commits landed. While it was open, 13 other pull requests opened and landed, in 46 minutes (5 to 98), and twelve
stayed open.

**The conflicts.** Of the 9 files in which our own branches met, 6 came up in the first merges and 3 in a late one.

**How we left the queue at 12:57.** The batch we had merged was rebuilt, which left our branch and `main` with three
common ancestors. Local `git` found no conflict. Taken alone, two of the three ancestors give conflicts in three
files. GitHub likely uses one.

**The two batches.** The first was #5077. Its own run failed later on the rule that the search pull request had
broken, and on one Windows test that then passed with the same Rust files. The second was #5079.

**Found without CI.** Local checks also caught a removed label that another branch read, and a helper called by the
name it had before it was renamed.

**The estimate of 12.9 hours** uses the own runs of a branch where they were complete, and the median of similar ones
where they were not. It leaves out the batches.

## Sources

- The main session's notes on the trial and on its incidents, which are not public.
- GitHub's jobs, pushes and queue events of 24 December, and the merges, replayed.
- The check for unused code, run on one branch.
- Pull requests #4975, #5032, #5050, #5052, #5073, #5076, #5077 and #5079.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

The maintainer did not review the first version before it was committed.

Text CC BY 4.0; code MIT. Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that joining the branches took 11 minutes. Those were the first 16 merges. The last
branches were joined during the first CI run, whose minutes are counted with the repairs, as the commits of #5050
show.
