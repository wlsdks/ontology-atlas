---
title: "The same change trial, a day later: the silent mistakes are gone, the size is not"
doc_type: experiment
status: historical
area: product
id: 2026-12-25-architecture-change-trial-repeated
date: 2026-12-25
subjects:
  - operation catalogue
  - app structure rules
  - listed features
method: trial
metrics:
  hand_files_read_first: 5
  hand_files_read_now: 5
  shared_files_edited_read_first: 2
  shared_files_edited_read_now: 1
  hand_files_failure_first: 8
  hand_files_failure_now: 9
  silent_leaks_first: 2
  silent_leaks_now: 0
  conflict_files_first: 7
  conflict_files_settled_by_tool_first: 0
  conflict_files_now: 5
  conflict_files_settled_by_tool_now: 5
  rebuild_s_median_now: 9.7
  rebuild_s_median_plus_120_now: 10.8
  removal_files_edited_first: 19
  removal_lines_edited_now: 2
  needless_refusals_folder_feature: 4
  shared_files_edited_folder_feature: 3
verdict: adopted
links:
  - docs/experiments/2026-12-24-architecture-change-trial.md
  - docs/architecture/small-features.md
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 5
  load_avg_1m_max: 10
  concurrent_agent_sessions: 4
  worktrees: 10
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "principal-engineer: opus high; lead: opus unrecorded"
  ci_runner: none
  base_commit: "20e22cab84"
---

# The same change trial, a day later: the silent mistakes are gone, the size is not

## Question

A day earlier Atlas's new structure caught more mistakes than the old one but made a small change larger
([the first trial](2026-12-24-architecture-change-trial.md)). After the repairs it led to, does the same
change cost less, and does anything still go wrong without a word?

## Why it mattered

Atlas will gain and lose many small features. The rest of the plan rests on that being cheap and safe.

## Method

An agent repeated the three changes of the first trial, their merge, growth and removal, in its own copy.
It then built a harder case: a feature that finds second copies in a folder and removes one when pressed.

What it found led to a repair. After it, the lead added one more feature by following the guide word for word:
it reads the open folder, counts unticked boxes and shows one line on a screen. Then it was taken out again.

An **operation** is one typed question or change the page asks of Rust. A **listed feature** has one folder and
one line in a list, and one more of each if it has Rust. "By hand" leaves generated files out.

## Results

| | First trial | Now |
|---|---|---|
| Add a read, by hand | 5 files, 81 lines | 5 files, 123 lines, of which a command wrote the start |
| Shared files edited for it | 6 lines in 2 | 1 line in 1 |
| Add a field | 3 files, 11 to 13 lines | 4 files, 14 added, 5 removed |
| Add a failure | 8 files, 68 lines | 9 files, 74 added, 17 removed |
| A failure without its sentence | passed unseen | refused, with code, language and file |
| A failure code misspelt on the page | passed unseen | refused by the type check |
| Merge two operations of two branches | 7 files in conflict, a tool settled none | 5 files, the tool settled all |
| Rebuild after an edit, median of 3 | 8.0 s | 9.7 s (8.8 to 13.5) |
| The same with 120 more operations | 10.9 s | 10.8 s (9.4 to 11.2) |
| Take the background notices out | 18 files deleted, 19 edited | 30 deleted, 2 lines edited |

- **The size of a change did not fall.** Shown. A failure costs the most, for its sentence in four languages.
- **Both silent mistakes are refused now.** Shown, by making each again.
- **A rebuild does not grow with the number of operations,** as far as we can tell: the ranges overlap.

**The harder case failed.** The rules let a listed feature name three things of the app, and the permission of
the open folder was not one of them. A feature that asked was refused. One that read a path the page had sent,
with no permission asked, passed every check. None that ships does so. This also fits what authors did: of 56
feature commits after the frame was there, none used it. That it is the reason is likely, not shown.

**After the repair,** the feature that reads the folder edited three shared files: one line in each list and
three lines in the screen that draws it. The command that writes its start took 19 s, once. The checks refused it
four times for nothing it did wrong: four sentences the app already had were asked for again in four languages, its
words were asked for in a second list, double quotes round an import were not recognised, and a line that stood
after the list of features broke a test. Taking it out was three deletions and two lines, and the type check then named the one screen left.

## What we changed

- A listed feature may take the open folder, reads it by the names below it, and gets no path. One that
  reaches a disk by itself is refused (`5beec7b9f4`, `1b491467d5`).
- The four needless refusals are gone (`e7673f8006`), and the guide says where a feature's words live
  (`63d012a1d6`).
- A place for listed features on the screen Needs you was built and measured (21 files, 184 lines added) and
  not kept: 2% of 600 feature commits touched that screen, and no listed feature asks for it.

This holds until the next ten features: if they still go round the frame, the frame is wrong.

## What it does not show

- **One author a part,** who knew the first trial. The lead who made the repair also tried it.
- **Nobody used the frame for real work yet.** Both features were made to be removed.
- The removal of today is of a feature already moved to the new way; the first was built the old way.
- Nothing was pressed in the running app; no Windows, no streams.
- Scaffold, merge and removal times are single runs. The load came from other work on the same Mac.

## Sources

- The trial's local archive: `engineering.md`, `times.tsv`, its scripts and logs, and the patch of each
  trial feature.
- The commits named above.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Follow-up (2027-01-01): the next 74 feature pull requests all went round the frame. [newer post](2027-01-01-adding-and-taking-out-real-features.md).
