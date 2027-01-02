---
title: After repairs, checks caught 2 mistakes they had missed, but small changes got no smaller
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

# After repairs, checks caught 2 mistakes they had missed, but small changes got no smaller

## In short

Our app should gain and lose many small features, so a small change has to be cheap and safe. A first trial had found
the new structure of the app safer than the old one, but not cheaper. We repaired it and made the same changes again a
day later. Two mistakes that had passed unseen are now refused. The size of a change did not fall: a new kind of
error still takes edits in 9 files, against 8 before.

A harder case, a feature that works in the person's folder, showed a gap in the rules, which we closed. Each part had
one author, and both features of this trial were built to be removed again.

## Why we asked

We expect to add and drop many small features in Ontology Atlas, our desktop app for mapping codebases. Its pages are
written in TypeScript and ask a part in Rust for everything on the disk. In the new structure of the app, each such
question stands in one list, and the types that the page uses are generated from Rust.

In [the first trial](2026-12-24-architecture-change-trial.md), a new kind of error without a sentence for the person
went through every check. So did an error code misspelt on the page. Repairs followed. The rest of our plan rests on
small changes being cheap and safe, so we had to know what the repairs had done.

## How we tested

An agent repeated the three changes of the first trial in its own copy of the code. A page got a new question to ask
of Rust, an answer got one more field, and a question got one more way to fail. The agent also repeated three other
parts of that trial: merging two branches, rebuilding with 120 more questions, and taking a feature out. It counted
what had to be written by hand, without generated files.

Then it built a harder case: a feature that finds second copies in a folder and removes one when the person presses a
button.

Atlas has a fixed place for a small feature, which we call the frame. A **listed feature** has one folder and one line
in a list, and one more of each if it has Rust code. After this trial had led to repairs of its own, the main session,
which is the agent that hands out the work, added a feature to the frame by following our guide word for word. The
feature reads the open folder, counts unticked boxes and shows one line on a screen. Then it was taken out again.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1, Node.js® 24.24.0, pnpm 10.34.9 and Rust
1.100.1, from commit 20e22cab84. The agents ran on an Opus model whose version we did not note. Other work ran beside
them, with 4 agent sessions and a load average of 5 at the start and 10 at most.

## What we found

### Two silent mistakes are refused, and the changes are no smaller

We made both mistakes again, and both were refused:

| Mistake | First trial | Now |
|---|---|---|
| A new kind of error has no sentence for the person | passed unseen | refused, with the code, the language and the file |
| An error code is misspelt on the page | passed unseen | refused by the type check |

The same changes cost about what they had cost before or more. Only the shared files, which every feature has to edit,
went down. The lines are added lines, unless the cell says otherwise:

| Change, by hand | First trial | Now |
|---|---|---|
| Add a question | 5 files, 81 lines | 5 files, 123 lines, including those that a command wrote |
| Shared files edited for it | 6 lines in 2 files | 1 line in 1 file |
| Add a field | 3 files, 11 to 13 lines | 4 files, 14 lines added, 5 removed |
| Add a kind of error | 8 files, 68 lines | 9 files, 74 lines added, 17 removed |

The new kind of error costs the most, because its sentence is written in four languages.

### Merging, removing and rebuilding

| Task | First trial | Now |
|---|---|---|
| Merge two questions from two branches | 7 files in conflict, our tool settled none | 5 files, our tool settled all |
| Take the background notices out | 18 files deleted, 19 edited | 30 files deleted, 2 lines edited |
| Rebuild after an edit, median of 3 | 8.0 s | 9.7 s (8.8 to 13.5) |
| The same with 120 more questions | 10.9 s | 10.8 s (9.4 to 11.2) |

The first two rows are not like for like. Our tool is a program that settles some merge conflicts by itself, and in
the first trial a helper that it calls was not installed. The notices had been built the old way then, and had been
moved to the new way before we took them out again.

A plain rebuild took longer than in the first trial, and we have no explanation for it. As far as we can tell, the
time does not grow with the number of questions, since the two ranges of today overlap.

### The harder case failed

The rules let a listed feature name three things of the app. The permission for the folder that the person has opened
was not one of them. This is what the agent met:

| What the feature did | What the checks said | What they should have said |
|---|---|---|
| Asked for the permission, then read the folder | refused | passed |
| Read a path that the page had sent, without asking | passed | refused |

No feature that we ship does the second. We also looked at 56 feature commits made since the frame existed, and none
had used it. The missing permission is probably the reason, but we did not show it.

### After the repair, a feature could read the folder

The feature that counts unticked boxes edited three shared files: one line in each of the two lists and three lines in
the screen that draws it. The command that writes its start took 19 s, in one run.

The checks refused it four times for nothing it had done wrong. Taking it out again was three deletions and two lines,
and then the type check named the one screen that still drew it.

## What we changed

- A listed feature may now use the open folder. It reads the files by their names below the folder and never gets a
  path, and one that reaches the disk by itself is refused (5beec7b9f4, 1b491467d5).
- The four needless refusals are gone (e7673f8006), and the guide says where a feature keeps its words (63d012a1d6).

We also built a place for listed features on another screen, called Needs you, and did not keep it. It took 184 added
lines in 21 files. Of 600 feature commits, 2% had touched that screen, and no listed feature asks for it.

We will look again after the next ten features. If they do not use the frame either, we will take the frame to be
wrong.

## What this does not show

- Each part had one author who knew the first trial. The agent that made the repair also tried it out.
- Nobody had used the frame for real work yet. Both features were made to be removed.
- Nothing was pressed in the running app. We did not try Windows or answers that arrive in parts (streams).
- The times for the start of a feature, the merge and the removal are single runs, on a Mac that did other work.

## Details

The four needless refusals:

- Four sentences that the app already had were asked for again in four languages.
- The feature's words were asked for in a second list.
- Double quotes around an import were not recognised.
- A line after the list of features broke a test.

## Sources

- The trial's own archive, which is not public: `engineering.md`, `times.tsv`, its scripts and logs, and the patch of
  each trial feature.
- The commits named above.
- The [first trial](2026-12-24-architecture-change-trial.md): its figures, and the helper that was not installed.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its respective owner.

Follow-up (2027-01-01): the next 74 feature pull requests all went round the frame. [newer post](2027-01-01-adding-and-taking-out-real-features.md).

Reworded (2027-01-02): the first version is in the repository's history.
