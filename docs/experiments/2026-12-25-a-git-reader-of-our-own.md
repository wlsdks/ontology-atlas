---
title: For an unchanged folder, asking Git better took 55 ms of CPU, not 496; our reader took 48
doc_type: experiment
status: historical
area: product
id: 2026-12-25-a-git-reader-of-our-own
date: 2026-12-25
subjects:
  - reading worktrees
  - Git status and diff
method: trial
metrics:
  cpu_ms_quiet_git_today: 496
  cpu_ms_quiet_git_asked_well: 55
  cpu_ms_quiet_own_reader: 48
  random_steps: 980
  random_steps_wrong: 0
  cases: 17
  cases_wrong: 6
verdict: rejected
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: 10
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: none
  pnpm: none
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "designer: unrecorded unrecorded"
  ci_runner: none
  base_commit: none
links:
  - docs/experiments/2026-12-25-git-maintenance-and-many-worktrees.md
---

# For an unchanged folder, asking Git better took 55 ms of CPU, not 496; our reader took 48

## In short

Our desktop app asks Git® what each AI agent changed in its folder. We wanted to know whether our own code should read
that. For one folder without changes, a look takes 496 ms of CPU the way we ask today. Asking Git with better settings
took 55 ms, and our own reader 48 ms.

We dropped our reader and plan to ask Git better. For that folder it saved 7 ms more. It saved far more in two
cases, but its answer differed from Git in 6 of 17 special cases, after 980 random steps had shown none. The
times are medians of a few rounds on one busy Mac. We have not measured the saving in
the app.

## Why we asked

Each AI agent works in a worktree, a folder of its own for the same repository. Our app, Ontology Atlas, shows what
the agent changed there, file by file, with the number of lines. Every such look costs CPU.

## How we tested

An agent built a throwaway reader in Rust and compared four ways to get the same answer:

- Today: `git status -uall`, then `git diff --numstat`.
- Asked well: the same two commands on a private copy of the index that Git keeps, with `core.preloadIndex=false` and
  `core.untrackedCache=true`. The second command runs only for the names that the first one gave.
- Our reader, full: it looks at every file.
- Our reader, named files: it looks only at the files that macOS had reported as changed.

The four took turns, always in this order, for five rounds, and for three when every file had a new date or 7,843
files were rewritten. The caches were warm.

To see whether our reader was right, we compared it with Git in two tests. One made random changes of 24 kinds in
three small worktrees and compared after each step. The other went through 17 special cases that we had listed by
name, such as a folder replaced by a link.

**Environment.** 25 December 2026, a Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1, Rust 1.100.1 and Git
2.54.0. The repository had 15,583 files in 1,876 folders. The load was between 10 and 45. The machine and the compiler
were read afterwards, and the model of the agent was not recorded.

## What we found

### Most of the saving is in how we ask

Each figure is the median CPU time in ms for one look at all the worktrees of its row:

| Changed files | Worktrees | Today | Asked well | Our reader, full | Our reader, named files |
|---|---|---|---|---|---|
| none | 1 | 496 | 55 | 48 | 3 |
| none | 10 | 3,720 | 591 | 487 | 20 |
| one in each worktree | 10 | 3,882 | 1,626 | 578 | 118 |
| all, but only their dates | 1 | 5,439 | 1,821 | 56 | 55 |

The figures in the row with one changed file in each worktree are too high. The file we had picked cost Git about 100
ms by itself, where other files cost 13 ms. We do not know why.

Our full reader wins clearly in two cases: when every file gets a new date, and when one file changes in each of ten
worktrees.

Asking well is not always quicker for the person who waits. With one changed file in each of ten worktrees it used
less CPU, but the wait grew from 1,101 to 1,644 ms.

Looking only at the files that macOS reports is the cheapest way and the least safe. Once, the system's notices
reported 6 of 30 changes and gave no sign of the rest.

### The random test missed the cases in which our reader was wrong

After 980 random steps our reader had never differed from Git. In the 17 special cases it then differed in these six:

- a file name changed only between upper and lower case
- a new file name with letters stored apart from their accents
- a folder replaced by a link
- a repository inside the worktree
- the `ident` attribute
- files marked `assume-unchanged`

The random test never made any of them. It had found real faults before it ran clean, and we did not record how many.
We repaired none of the six, since asking Git avoids them all.

## What we changed

We dropped the reader, and we plan to ask Git better.

One more reason speaks against shipping a reader. The agent reports that it opened no source code of Git or of other
copyleft projects, only public documentation. But a part that decodes numbers, which it had written from the model's
memory, resembled what it recalled of the one in Git. It was replaced by one written from the description of the
format. We cannot show where code that a model writes from memory comes from, and so cannot rule out that it repeats
code under another licence.

## What this does not show

- We have not measured the saving inside the app.
- We kept medians without ranges, and the load was heavy and changed during the runs.
- The list of six may not be complete. We did not keep the output of the 17 cases. The agent's note also says that
  rules for ignored files that stand outside the worktree go out of date in our reader, and the six may not include
  that.
- We did not try every way. A Rust library and the monitor built into Git were timed for the status alone, and we left
  them out.
- It was one Mac and one repository.

The result holds as long as asking Git well stays close to our own look. We would look again if it saves less than
half of the CPU inside the app, or if changes of every file's date turn out to be common.

## Details

The full table. Each cell gives the median wait and, after the stroke, the median CPU time, both in ms:

| Changed files | Worktrees | Today | Asked well | Our reader, full | Our reader, named files |
|---|---|---|---|---|---|
| 0 | 1 | 320 / 496 | 58 / 55 | 49 / 48 | 7 / 3 |
| 0 | 5 | 959 / 2,214 | 292 / 247 | 228 / 210 | 24 / 11 |
| 0 | 10 | 1,152 / 3,720 | 731 / 591 | 491 / 487 | 36 / 20 |
| 1 | 1 | 203 / 384 | 178 / 169 | 169 / 159 | 133 / 110 |
| 1 | 10 | 1,101 / 3,882 | 1,644 / 1,626 | 593 / 578 | 124 / 118 |
| 50 | 1 | 288 / 374 | 155 / 98 | 137 / 101 | 57 / 32 |
| 50 | 10 | 1,571 / 3,721 | 965 / 894 | 570 / 532 | 94 / 70 |
| all, new dates only | 1 | 11,927 / 5,439 | 4,437 / 1,821 | 75 / 56 | 216 / 55 |
| 7,843 rewritten | 1 | 2,522 / 1,361 | 2,430 / 1,307 | 1,438 / 1,349 | 2,048 / 1,474 |

The rows with one changed file are too high, as said above.

Other things we learned on the way:

- Much of today's cost is threads. One setting took a status from 152 to 42 ms of CPU, for 19 ms more wait.
- macOS can list a folder with the details of its files in one call. That cost more CPU, 73 to 100 ms, than asking
  file by file, 30 to 37 ms.
- The worst thing we found had nothing to do with reading: [commits were lost under heavy parallel
  writing](2026-12-25-git-maintenance-and-many-worktrees.md).

## Sources

- `note.md`, the note of the agent that built the reader: every figure above, and the statement about source code.
- `cost.rs`: the four ways and their order. `fuzz.rs` and `cases.rs`: the two tests.

These files are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
