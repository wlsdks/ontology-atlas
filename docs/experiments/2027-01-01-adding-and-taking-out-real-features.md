---
title: "No real feature came in by our frame, and taking one out leaves parts no check names"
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

# No real feature came in by our frame, and taking one out leaves parts no check names

## Question

Atlas offers one way to add a small feature: one folder and one line in a list, a **listed feature**. Do real
ones come in that way, and what does taking one out whole cost? None of 74 feature pull requests did.
Agents took three features out in 4.0 to 15.9 minutes, but in two of them 15 of 25 edited places could have
been forgotten with no check failing.

## Why it mattered

[The last trial](2026-12-25-architecture-change-trial-repeated.md) set its own test: if the next ten features
still go round the frame, the frame is wrong.

## Method

**Adding.** We asked Git® which lines of each `feat` pull request merged after `570f3d555f` still stand at
`c69d00cfa9`, tests and generated files left out. A **place** is one unbroken run of such lines in a file that
existed before.

**Undoing.** We reverted each feature pull request since 2026-12-27, and each `feat` or `fix` commit since
2026-12-20, onto that commit with `git merge-tree`.

**Taking out.** Three agents each removed one feature in a throwaway worktree, from the same one-sentence brief.
For the two smaller ones a script then put back each edited place alone and ran the type check, `knip` and the
message contracts. Nothing was merged. Load, about 16, came from other sessions.

## Results

**No feature used the frame.** Shown. The list has held the same two since 2026-12-26.

| Median per pull request | All 74 | 47 that touched at most 12 modules |
|---|---|---|
| New files still standing | 7 | 4 |
| Existing files it left lines in | 20 (75th percentile 45) | 11 (19) |
| Places | 69 | 48 |

- The 47 are the nearest to single features. 79% of their lines stand in files of their own, yet 41 left ten or
  more lines in one existing file. A rough classifier calls about half of those left lines logic and 6% imports.
- The cost is spread thin: the ten most touched files hold 17% of 2,491 places, in 440 files.
- Of 87 feature pull requests since 2026-12-27, 34 changed the Work screen and 32 `src-tauri/src/lib.rs`, which
  grew from 1,838 to 2,486 lines in five days.

**Git does not undo a feature.** Shown. Of the 87, 2 reverted with no conflict and 3 with none in code. Of single
commits, 72 of 860 `feat` and 991 of 3,240 `fix` reverted clean in code.

**Agents take one out in minutes.** One run each:

| | Agent notices | Recent work on the start page | Own project folders in Work |
|---|---|---|---|
| How it was built | listed | light | woven in |
| Own lines, with tests | 2,742 | 606 | 381 |
| Existing files edited | 42 | 18 | 15 |
| Minutes | 15.9 | 4.6 | 4.0 |
| Tokens | 335k | 202k | 199k |

The listed one is the largest and oldest, so the ways are not compared.

**The guide took too much and too little.** Shown. The lead first removed the notices by the guide alone. The checks
named the page's leftovers, but not two things. The notices sent while the window is closed stand elsewhere, and
would have stayed as dead code. The folder also held a disk notice and the switches of Moru, the app's companion,
which would have gone without a word. The agent moved those two out first.

**Of 25 places put back, 10 were noticed and 15 were silent (60%).** Shown. The silent ones:

| Kind | Places |
|---|---|
| Shared code widened for the feature | 6 |
| Scripts and words of sample pictures | 3 |
| Tests, which this run did not execute | 3 |
| Words, four languages counted as one | 2 |
| A comment | 1 |

**History is a hint, not a list.** In 33 past removals, the commits that wrote the removed files, plus whoever
imports them, named 26% of the code files edited; 31% of the files named were right. For the two Work features
they named 12 of 15 (folders) and 10 of 18 (recent work).

## What we changed

Documents only, in the pull request of this post:

- The guide no longer says the checks name all that is left, and asks what else lives in the folder first.
- Refit-3, the planned repair of these seams, puts the first seat in the list of Work and asks for two checks.
- An idea proposes this drill before each release.

This holds until features arrive through the list; `git log` of it shows that.

## What it does not show

- **Whether a seat in Work lowers the cost.** Untested, hence the verdict.
- One agent per feature, no variance; we measured a frame we built.
- No removal was seen in the running app, and the agents compiled no Rust.
- A `feat` pull request often changes an existing feature. Many join several slices, which overstates conflicts.
- The put-back count leaves out documents, stored choices and published pictures. The three tests would probably
  fail if run.
- **How many words are unread.** The last name of 186 of 14,449 message keys is nowhere in product code, but 164 fit
  a name built at run time and 6 are read as a group.
- Many of the 33 past removals dropped unused code, not a feature.

## Sources

- The trial's local archive: `feat.json`, `blame.json`, `backtest.json`, the put-back logs `s2.txt` and `s3.txt`,
  the three patches and the scripts.
- The lead's run notes: minutes, tokens and the removal by the guide.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
Git® is a trademark of its respective owner.
