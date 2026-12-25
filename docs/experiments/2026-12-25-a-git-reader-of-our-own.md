---
title: Is a Git reader of our own worth building?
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

# Is a Git reader of our own worth building?

## Question

Should Atlas read worktrees with its own code instead of asking Git®? No. For one quiet worktree, asking Git
well cost 55 ms of CPU, against 496 ms the way Atlas asks today and 48 ms for our own full look. Our reader
also differed from Git in 6 of 17 named cases, after 980 random steps without one difference.

## Why it mattered

Atlas shows what each agent's worktree changed, by file and line count. Each question costs CPU.

## Method

An agent, the designer, built a throwaway reader in Rust and compared four ways to one answer:

- **Today**: `git status -uall`, then `git diff --numstat`.
- **Asked well**: the same two commands on a private copy of the index, with `core.preloadIndex=false` and
  `core.untrackedCache=true`; the second runs only for names the first gave.
- **Own, full**: our reader looks at every file. **Own, named**: only at files that macOS notices named.

The ways took turns, always in this order: five rounds, three for the last two rows. Caches were warm.
Correctness had two tests: random acts of 24 kinds in three small worktrees, compared with Git after
each step, and 17 named cases.

Environment: 2026-12-25, Git 2.54.0, 15,583 files in 1,876 folders, load 10 to 45. Hardware and compiler
were read afterwards.

## Results

Median wall / CPU in ms, from `note.md`.

| Changed files | Worktrees | Today | Asked well | Own, full | Own, named |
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

**Most of the saving is in the asking.** For a quiet worktree, our full look saves only 7 ms of CPU more. It
wins clearly when every file gets a new date, or one file changes in each of ten worktrees.

**Asking well is not always faster.** With one changed file in each of ten worktrees, CPU fell from 3,882 to
1,626 ms but the wait grew from 1,101 to 1,644 ms.

**Looking only at named files is cheapest and least safe.** This Mac's notice service once reported 6 of 30
changes and gave no sign of the rest.

**Our reader was wrong where the random test did not look.** The note marks these as differing from Git: a
name changed only in case, a new name with decomposed letters, a folder replaced by a link, a repository
inside the worktree, the `ident` attribute, and files marked `assume-unchanged`.

None was repaired. Asking Git avoids them all.

**What surprised us**

- Much of today's cost is threads: one setting took a status from 152 to 42 ms of CPU, for 19 ms more wait.
- Listing a folder with its details in one macOS call cost more CPU, 73 to 100 ms, than asking file by file,
  30 to 37 ms.
- The worst thing found was not reading: [commits lost under heavy parallel
  writing](2026-12-25-git-maintenance-and-many-worktrees.md).

**What was wrong at first**

- The random test found real faults before it ran clean; how many was not recorded. It never
  held the 6 cases above.
- The one-file rows are too high: the file picked cost Git about 100 ms alone, others 13; why is unknown.
- One number decoder, written from a model's memory, resembled what it recalled of Git's own. It was replaced
  by one written from the format's description.

The designer reports opening no source code of Git or of other copyleft projects, only public documentation. A
model's memory cannot be shown to be clean: one more reason not to ship a reader.

## What we changed

The reader is dropped; we plan to ask Git better.

## What it does not show

- **The saving inside the app.** Not measured yet.
- **Spread.** The note keeps medians without ranges, under heavy and changing load.
- **A full list of faults.** The output of the 17 cases was not kept. The note also says ignore rules outside
  the worktree go stale, which its 6 may not include.
- **All ways tried.** A Rust library and Git's own monitor were timed for status only and are left out.
- **Other systems.** One Mac, one repository.

The result holds while asking Git well stays close to our own look. Look again if it saves less than half the
CPU inside the app, or if mass date changes prove common.

## Sources

- `note.md`, the designer's note: every figure above and the source-code statement.
- `cost.rs`: the four ways and their order. `fuzz.rs`, `cases.rs`: the two tests.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.
