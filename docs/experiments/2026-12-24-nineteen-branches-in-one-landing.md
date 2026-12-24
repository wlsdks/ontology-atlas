---
title: "19 branches in one landing: 4 h, mostly not repair"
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

# 19 branches in one landing: 4 h, mostly not repair

## Question

Is it faster to join every finished branch, settle only conflicts, check once and let one agent repair,
than to land each alone? **Undecided.** Nineteen branches reached `main` in 239 minutes. Joining took 11, repair
with its test runs 91; the other 138 went into catching up with `main` and queueing.

## Why it mattered

Our rule allows four parts in one branch. That morning we had opened ten pull requests in 33 minutes, and
three landed.

Written down beforehand as speaking against it: a red run hides the guilty branch; all wait for the
slowest repair; `main` moves.

## Method

One trial by one lead agent, 24 December 2026, Korean time (UTC+9):

1. From `main`, merge each branch with `git merge --no-ff`, starting with the largest.
2. A script keeps both sides where both only add to a list; any other conflict is settled by reading.
3. Check types, push, open one pull request (#5050). One agent repairs every red result there.
4. Land through the queue, which tests waiting pull requests together (a "train").

We replayed each merge from its commits and counted each CI job once.

## Results

| | Trial | Three that landed that morning | Earlier, over 10 parts |
|---|---|---|---|
| Pull requests | 1 | 3 | 15 |
| Files, median | 1,460 | 12 | 341 |
| Opened to `main`, min | 217 | 28 (7 to 34) | 58 (17 to 429) |
| First commit to `main`, h | 40.4 | 1.0 (0.7 to 3.5) | 6.9 |
| CI machine hours | 10.7 | 2.4 in all | not counted |

It opened with 1,135 files and later took in #5032 of another computer. The three needed no Mac. During the
trial 13 others opened and landed, in 46 minutes (5 to 98); twelve stayed open. Some waited for a Mac too: #5052, four files, took 78. So did the earlier landing nearest in size, 38 parts and 1,793 files: size alone
does not explain 217.

**Where the time went**

| From | Minutes | What |
|---|---|---|
| 11:01 | 11 | 16 merges |
| 11:12 | 11 | Repairs before the pull request |
| 11:23 | 61 | First run, its repairs, the last parts |
| 12:24 | 19 | Second run, one repair |
| 12:42 | 61 | Four pushes: other landings taken in, last repair at 12:50 |
| 13:43 | 77 | Queue: one train given up after 17, the next 60 |

**`main` moved. Shown.** Six pushes followed the first. Of the five after 12:36, four took in another
computer's landings and two did nothing else. Those merges conflicted in 9 files, as many as
our own parts did (6 at first, 3 in a late one).

**Out of the queue at 12:57.** We had merged a train that was then rebuilt, which left three common
ancestors. Local `git` found no conflict; from two of the three, taken alone, three files conflict. GitHub
likely uses one.

**The last 77 minutes. Shown.** The first train, #5077, was closed because the one before it was red: a
search pull request, not ours, broke a rule. Its own run later failed on that, and on one Windows test
that then passed with the same Rust files. The second, #5079, was green but for one Mac test at 14:26. It lost its
machine twice and ended at 15:00.

**What CI found**

| Red | Origin | Visible before joining? |
|---|---|---|
| Unused-code check | One part | Yes: that part alone gives the same ten findings |
| 17 cases of one file | One part's clock | Likely |
| Windows: a clone without a committer name | One part | Yes |
| A message no code reads | Two parts together | No |
| A test replacing a shared module | A part and a newer rule of `main` | Only with that `main` |
| Agent program over 20 MiB | A month's growth; `main` showed 20.0 | Partly |

The first three parts had never had a CI run. Local checks also found a removed label another part
read, and a renamed helper called by its old name.

**The three fears.** Every cause was traced to its part. Everything did wait, but more
for `main` and the queue than for a repair: nine of our pull requests closed with this one.

**Machine time: no clear difference.** One run for each part would cost about 12.9 hours, an estimate: own runs
where complete, else the median of similar ones, without trains. The parts had already used 5.4.

## What we changed

Nothing in the rule; the maintainer decides.

- **For:** conflicts between parts, unseen against `main`, settled in 11 minutes; one list of failures.
- **Against:** small finished work waited four hours; 1,460 files kept meeting other landings.

Practices, not enforced: merge `main` or a train that stands; settle lines, never a whole file (one such merge
dropped our tests; the compiler noticed); a skipped run is not a pass (three pushes had none).

## What it does not show

- One trial, no spread, notes by its own lead.
- How long the parts would have taken singly.
- The cost of a full disk, 13:05 to 13:32: CI ran on.
- Parts already checked: several were not.
- What reached `main` broken: we watch until 2026-12-31.

## Sources

Lead's trial and incident notes; GitHub's jobs, pushes and queue events of 24 December; replayed merges; the
unused-code check on one part; pull requests #4975, #5032, #5050, #5052, #5073, #5076, #5077, #5079.

Written with AI agents; not reviewed by the maintainer before it was committed.

Text CC BY 4.0; code MIT. Git® is a trademark of its respective owner.
