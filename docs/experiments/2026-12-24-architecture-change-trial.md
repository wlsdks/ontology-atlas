---
title: "The new structure: safer here, but not cheaper"
doc_type: experiment
status: historical
area: product
id: 2026-12-24-architecture-change-trial
date: 2026-12-24
subjects:
  - operation catalogue
  - app structure rules
  - conflicts:resolve
method: trial
metrics:
  faults_planted: 5
  faults_caught_new: 4
  faults_caught_old: 2
  hand_files_median_new: 5
  hand_files_median_old: 6
  hand_lines_added_median_new: 68
  hand_lines_added_median_old: 42
  conflict_files_new: 7
  conflict_files_old: 6
  rebuild_s_median_before: 8.0
  rebuild_s_median_plus_120_new: 10.9
  rebuild_s_median_plus_120_old: 9.1
  removal_files_deleted: 18
  removal_files_edited: 19
  removal_lines_deleted: 2352
  removal_lines_added: 16
verdict: inconclusive
links:
  - docs/architecture/migration.md
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 11.58
  load_avg_1m_max: 37.16
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: none
  ci_runner: none
  base_commit: "be92d767c78dbf1427af1249490da9bb630df35e"
---

# The new structure: safer here, but not cheaper

## Question

Does Atlas's new Rust structure make small changes cheaper and safer than the old way? Safer, in this
trial: it caught 4 of 5 planted mistakes, the old way 2. Cheaper, no: the median change took 68 added
lines by hand against 42. By the rule we fixed before starting, the new way lost.

## Why it mattered

Atlas will gain and drop many small features. We wanted a test before moving the rest of the app.

## Method

In the new way a page's request to the app is an operation in a catalogue, and the page's types are
generated from Rust. In the old way it is a command on a list, with page types by hand.

One agent made the same changes both ways: a read (twice, for two facts), a field and a
failure. The order alternated, but the second pass was mostly copying.

**The rule:** new loses if its median hand lines or files reach old's, or if it catches no more plants.

Environment: one Mac, 2026-12-24, 09:49 to 10:53 KST, warm caches, four compile jobs. Checks ran once,
rebuilds three times.

## Results

**Cost**, by hand. Concepts are this repository's own names.

| Change | New | Old |
|---|---|---|
| Add a read | 5 files, 81 lines, 13 concepts | 6 files, 95 lines, 8 concepts |
| Add a field | 3 files, 11 to 13 lines | 4 files, 10 lines |
| Add a failure | 8 files, 68 lines | 7 files, 42 lines |

A program wrote about 43 more lines for the new read. These are added lines. Recounted as our protocol
said, added plus removed without blanks, new needs more every time: 89 against 76, 16 to 20 against 12, 77
against 44.

The report gave the read's checks as 52 s new and 31 s old, but from different facts. Like for like,
the first fact took 52.0 s new and 53.4 s old; the second 42.1 s, with one rule still failing, and 31.1 s.

**What each asks for.** A stale page type fails in 45 s in the new way, and passes in the old. A failure
without its sentence fails in 0.8 s in the old way, and passes in the new.

**Planted mistakes**, most in several forms:

| Mistake | New | Old |
|---|---|---|
| Page uses a wrong name | fields caught, a misspelt failure code missed | fields missed, code not tried |
| Folder opened without its permission check | caught | one form only by the author's own test, one not fully run |
| A read that can wait for ever | caught; a slow read is cut at 5 s | one form caught, the other not logged |
| Second reader of a fact another part owns | one of two forms | one of two forms |
| Renamed in Rust only | fields caught, failure code missed | fields missed, failure code caught |

The report counts 4 and 2. Counting any caught form, on both sides, gives 5 and 3.

**Merging** two operations made on two branches left 7 files in conflict in the new way, in 10 hunks, and 6 in
the old. Across two domains the new way had none, but that pair carried no failure sentences.
`pnpm conflicts:resolve` settled none; the merge helper it calls was not installed.

**Growth.** With 120 more operations a rebuild went from a median of 8.0 s (7.8 to 8.0) to 10.9 s (8.9 to
17.2, unexplained) in the new way and 9.1 s (8.0 to 10.2) in the old. The new way's structure rules took
10.8 s, then 10.9 s; page types 2.7 s both times. Old fails the rules: its list may only shrink.

**Removal.** Taking out background notices, built the old way, deleted 18 files and edited 19: 2,352 lines,
about 1,900 without messages and generated lists. Checks found almost all. Five `atlas.agentAttention.*` keys
stay on the disk, and the folder also held state other screens use.

## What we changed

- **The structure stays**, though by our rule it lost. We keep it for the mistakes it catches, not its cost.
- **Slices S31 to S37 joined the migration plan.** S34 is to make a missing sentence fail and register an
  operation in one line; S35, to let a feature leave whole.

This holds until S34 lands: then a misspelt failure code should fail `pnpm typecheck`.

## What it does not show

- **One author for both sides**, its model not recorded, one run a change.
- **Fetches only**: no acts, no streams. The merge and growth operations were stubs or copies.
- **No Windows, no browser, no running app.**
- **Partial resemblance to real work**: the last ten changes of the new side add no feature.
- Concept counts have no list behind them; the author chose the plants.

## Sources

- The trial's local archive: `protocol.md`, `times.tsv`, `trips.txt`, `plant.py` and its run logs.
- Its local commits, `be92d767c7` to `a62eb1e0d6`, and `126579a31e` for the removal, recounted for lines,
  files and conflicts.
- The trial's report, for concepts, generated lines, the 4 and 2, and the ten changes.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
