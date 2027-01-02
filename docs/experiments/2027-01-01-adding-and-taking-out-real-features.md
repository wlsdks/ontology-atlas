---
title: "None of 74 feature pull requests used our prescribed way to add a feature"
doc_type: experiment
status: historical
area: product
id: 2027-01-01-adding-and-taking-out-real-features
date: 2027-01-01
subjects:
  - listed features
  - feature removal
  - Work screen
method: trial
metrics:
  feature_pull_requests: 74
  feature_pull_requests_listed: 0
  existing_files_kept_median: 20
  places_kept_median: 69
  small_feature_pull_requests: 47
  small_existing_files_kept_median: 11
  small_places_kept_median: 48
  reverts_tried: 87
  reverts_clean_in_code: 3
  removal_files_edited_listed: 42
  removal_files_edited_light: 18
  removal_files_edited_woven: 15
  removal_minutes_listed: 15.9
  removal_minutes_light: 4.6
  removal_minutes_woven: 4.0
  tokens_k_listed: 335
  tokens_k_light: 202
  tokens_k_woven: 199
  put_back_places: 25
  put_back_places_silent: 15
  history_recall_code_share: 0.26
  history_precision_share: 0.31
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 16
  load_avg_1m_max: none
  concurrent_agent_sessions: 6
  worktrees: 11
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.101.0 (4fe83d837 2026-12-22)"
  models: "lead: opus unrecorded; implementer: opus medium"
  ci_runner: none
  base_commit: "c69d00cfa9"
links:
  - docs/experiments/2026-12-25-architecture-change-trial-repeated.md
  - docs/architecture/small-features.md
  - docs/specs/2026-12-27-refit.md
  - docs/ideas/take-one-feature-out.md
  - docs/research/2027-01-01-adding-and-removing-features.md
---

# None of 74 feature pull requests used our prescribed way to add a feature

## In short

We had built a fixed way to add a small feature to our app: one folder, and one line in a list. Do real features
come in that way, and what does it cost to take one out again? None of 74 feature pull requests used it.

AI agents took three features out in 4.0 to 15.9 minutes, once each. For two, a script then put back 25 edited
places one at a time, to see whether a check notices a forgotten one. At 15 none did; three of those are tests,
which we did not run. In response we changed only our documents. Whether a fixed place to plug features in lowers
the cost is not tested.

## Why we asked

In [the last trial](2026-12-25-architecture-change-trial-repeated.md) we tried our way to add small features to
Ontology Atlas, a desktop app with a map of a codebase. The features were made for the test. We wrote down when to
call the way wrong: if the next ten features still go round it.

## How we tested

**Adding.** We took the pull requests marked as a feature (`feat`) that were merged after commit `570f3d555f` of 27
December 2026. For each, we asked Git® which of its lines still stand at `c69d00cfa9`, without tests and generated
files. A **place** is one unbroken run of such lines in a file that existed before.

**Undoing with Git.** We reverted each feature pull request since the start of 27 December, and each feature or
repair commit since 20 December, onto `c69d00cfa9` with `git merge-tree`. These are 87 pull requests and not 74,
because they include those merged earlier on that day.

**Taking out with agents.** Three agents each removed one feature in a throwaway copy of the repository. Each got
the same request of one sentence. For the two smaller features, a script then put back each edited place alone. Here
a place is an edited file, and the same texts in four languages are one place. Documents do not count. So there are
fewer places (25) than edited files (33). The script ran the type check, a search for unused code (`knip`) and the
tests for the app's texts. A place is **silent** when none of them fails, so that none of them would tell an agent
that forgot it. Nothing was merged.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1, the Node.js® runtime 24.24.0 and Rust
1.101.0. The removing agents ran Claude Opus at medium effort. The load was about 16 and came from other sessions.
There were 6 sessions of agents and 11 working copies of the repository.

## What we found

### No feature used the list

The list has held the same two features since 26 December. Our sign that the way is wrong was the next ten features
going round it, and we count it as met. The 74 pull requests are not 74 new features, though, since many change an
existing one. They left lines in many existing files:

| Median per pull request | All 74 | The 47 that touched at most 12 modules |
|---|---|---|
| New files still standing | 7 | 4 |
| Existing files with its lines | 20 (75th percentile 45) | 11 (75th percentile 19) |
| Places in existing files | 69 | 48 |

The 47 are the nearest to single features. Of their lines, 79% stand in files of their own. Yet 41 of them left ten
or more lines in one existing file.

### Git does not undo a feature

Of 87 feature pull requests, 2 could be reverted with no conflict, and 3 with none in code. Of single commits, 72 of
860 feature commits and 991 of 3,240 repairs reverted without a conflict in code.

### Agents take a feature out in minutes

Each removal ran once. "Own lines" are the lines that belong to the feature alone, and "existing files" are files
that stay and had to be edited:

| | Notices from agents | Recent work on the start page | A person's own project folders |
|---|---|---|---|
| How it was built | our way, in the list | noted only as "light" | woven into a screen |
| Own lines, with tests | 2,742 | 606 | 381 |
| Existing files edited | 42 | 18 | 15 |
| Minutes | 15.9 | 4.6 | 4.0 |
| Tokens | 335k | 202k | 199k |

The notices are the largest and oldest of the three, so the table does not compare the ways of building.

Our guide says how to remove a listed feature. The main session first followed it alone for the notices, and it took
out both too little and too much:

| | |
|---|---|
| What the guide said to remove | The feature's folder and its line. The checks then name what is left |
| What would have stayed | The part that sends notices while the window is closed. It stands elsewhere, as dead code that no check named |
| What would have gone without a word | A notice about disk space and the switches of Moru, the app's companion. They stood in the same folder |
| What the agent did | It moved those two out first |

### At 15 of 25 places, no check failed

For the two smaller features, 10 of the 25 places were noticed and 15 (60%) were silent. The table sorts the 15:

| What the silent places were | Places |
|---|---|
| Shared code that had been widened for the feature | 6 |
| Scripts and words of sample pictures | 3 |
| Tests, which this run did not execute | 3 |
| Words, four languages counted as one place | 2 |
| A comment | 1 |

The three tests would probably fail if they were run.

## What we changed

We changed documents only:

- The guide no longer says that the checks name all that is left. It first asks what else lives in the folder.
- The planned repair makes the first fixed place for features in the list of the Work screen, where agents' tasks
  are shown. It also asks for two new checks.
- A new idea proposes to take one feature out before each release, as a drill.

The result holds until features arrive through the list. `git log` of that list shows when they do.

## What this does not show

- We did not test whether a fixed place in the Work screen lowers the cost. That is why we call the result
  undecided.
- One agent removed each feature, so we know nothing about the variance. We measured a way that we had built
  ourselves.
- Nobody looked at a removal in the running app, and the agents compiled no Rust.
- A feature pull request often changes an existing feature. Many join several pieces of work, which overstates the
  conflicts.
- The count of silent places leaves out documents, stored choices and published pictures.

## Details

**Where the lines went.** The cost is spread thin: the ten most touched files hold 17% of the 2,491 places, which
lie in 440 files. A rough classifier calls about half of the lines that the 41 left in one file logic, and 6%
imports. Of the 87 feature pull requests since 27 December, 34 changed the Work screen and 32 changed one Rust file,
`src-tauri/src/lib.rs`. That file grew from 1,838 to 2,486 lines in five days.

**How places were counted.** Our notes on the 25 places say that documents are left out and that four languages
count as one. That an edited file is otherwise one place is the rule of the command that we wrote afterwards
(`455df7eb17`). It counts the same 12 places for recent work as we did by hand.

**What history tells.** Past commits are a hint and not a list. In 33 past removals, we took the commits that had
written the removed files, and the files that import them. Together they named 26% of the code files that were
edited, and 31% of the files they named were right. Many of those 33 removals dropped unused code and not a feature.
For two of our three features, history named 12 of 15 files (project folders) and 10 of 18 (recent work).

**Words nobody reads.** We could not count them well. The app's texts have 14,449 keys. Of these, 186 have a last
name that is nowhere in product code. But 164 of those fit a name that is put together while the app runs, and 6 are
read as a group.

## Sources

- The trial's own archive, which is not public: `feat.json`, `blame.json`, `backtest.json`, the logs of the places
  put back (`s2.txt` and `s3.txt`), the three patches and the scripts.
- The run notes of the main session: minutes, tokens and the removal by the guide. They are not public.
- #5580, for what followed from the trial, and the commit of that change, which says that our sign is met
  (`d429bef256`).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2027-01-01, except where it names a later day.

Text CC BY 4.0; code MIT. Node.js® and Git® are trademarks of their respective owners.

Reworded (2027-01-02): the first version is in the repository's history.
