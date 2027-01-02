---
title: Our new code structure caught 4 of 5 planted mistakes, the old one 2, but cost more lines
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

# Our new code structure caught 4 of 5 planted mistakes, the old one 2, but cost more lines

## In short

We had started to move our app to a new structure for its Rust code, and wanted to know whether it makes small changes
cheaper and safer. An AI agent made the same changes in both structures. The new one was safer here: it caught 4 of 5
planted mistakes, and the old one 2. It was not cheaper. The median change took 68 added lines by hand in the new
structure and 42 in the old.

By the rule we had fixed before the start, the new structure lost. We keep it all the same, for the mistakes it catches,
and have planned repairs for what it missed. One agent wrote both sides, each change once.

## Why we asked

We expect our desktop app, Ontology Atlas, to gain and lose many small features. Before we moved the rest of the app
to the new structure, we wanted to test what such a change costs in it.

## How we tested

The app has a page, which the person sees, and Rust code behind it. When the page wants something, it asks the Rust code.
The two structures differ in how such a request is written down:

- **Old:** a command on a list. The types that the page uses for it are written by hand.
- **New:** an entry in a catalogue of operations. The types for the page are generated from the Rust code.

One agent made the same changes in both: it added a request that reads something (twice, for two facts), a field in an
answer, and a new failure. It alternated the order, but the second pass was mostly copying. Then it planted five
mistakes, most of them in several forms, and looked at whether the checks noticed.

Our rule was fixed beforehand. The new structure loses if its median of lines or files written by hand reaches that of
the old one, or if it does not catch more of the planted mistakes.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Rust 1.100.1, on 2026-12-24 from 09:49 to 10:53 KST, with warm
caches and four compile jobs. The load over one minute was 11.58 at the start and 37.16 at most. Checks ran once and
rebuilds three times. The model of the agent was not recorded.

## What we found

The new structure lost by the first part of the rule, on lines. Its median of files, 5, is below the old one's 6, and it
caught more mistakes.

### Cost of a change

The new structure took fewer files for a read and for a field, and more files and lines for a failure. The counts are for
what was written by hand. "Names" are those of this repository that the author had to know:

| Change | New | Old |
|---|---|---|
| Add a request that reads | 5 files, 81 lines, 13 names | 6 files, 95 lines, 8 names |
| Add a field | 3 files, 11 to 13 lines | 4 files, 10 lines |
| Add a failure | 8 files, 68 lines | 7 files, 42 lines |

These are added lines. Our plan had said to count added and removed lines without blank ones. Counted that way, the
order for the read turns round, and the new structure needs more in every case: 89 lines against 76 for the read, 16
to 20 against 12 for the field, and 77 against 44 for the failure. We did not record how many blank and how many
removed lines make the difference. A program wrote about 43 more lines for the new read.

### What the checks noticed

Each structure catches something that the other lets pass. Take a failure for which nobody wrote the sentence that a
person should read. The old structure refused it after 0.8 s. The new one let it pass. With a type on the page that no
longer fits the Rust code it was the other way round: the new one failed after 45 s, and the old one said nothing. The
table says for each planted mistake whether a check of that structure noticed it:

| Planted mistake | New | Old |
|---|---|---|
| The page uses a wrong name | Caught for fields, missed for a misspelt failure code | Missed for fields, not tried for a failure code |
| A folder is opened without its permission check | Caught | One form was caught only by the agent's own test, one was not fully run |
| A read that can wait for ever | Caught. A slow read is cut off at 5 s | One form caught, the other not logged |
| A second reader of a fact that belongs to another part | One of two forms caught | One of two forms caught |
| A name is changed in Rust only | Caught for fields, missed for a failure code | Missed for fields, caught for a failure code |

The report of the trial counts 4 mistakes caught in the new structure and 2 in the old, and these are the figures in
our title. They cannot be read off the table, because most mistakes had several forms. We did not record here which
rows the report counted, or how it counted a mistake that was caught in one form and missed in another. If a mistake
counts as soon as any of its forms was caught, on both sides, the counts are 5 and 3. The 3 fits the table only if the
mistake with the folder is left out, which nothing but the agent's own test caught.

### Merging, growing and removing

Two requests that were added on two branches could not be merged without conflicts. In the new structure 7 files
conflicted, in 10 places. In the old one 6 files did. When the two belonged to different parts of the app, the new
structure had no conflict, but that pair had no sentences for failures. Our command for such conflicts,
`pnpm conflicts:resolve`, settled none, because the program it calls was not installed.

With 120 more requests, a rebuild took longer in both:

| Rebuild, three runs | Median | Range |
|---|---|---|
| Before | 8.0 s | 7.8 to 8.0 s |
| New, with 120 more | 10.9 s | 8.9 to 17.2 s |
| Old, with 120 more | 9.1 s | 8.0 to 10.2 s |

The ranges of the new and the old structure overlap, so the gap between them may be noise. We have no explanation for the
run of 17.2 s.

We also took a real feature out, the background notices, which were built in the old structure. That deleted 18 files,
edited 19 and took out 2,352 lines, or about 1,900 without texts and generated lists. The checks found almost everything
that had to go. Five stored values (`atlas.agentAttention.*`) stay on the person's disk, and the folder also held state
that other screens use.

## What we changed

The new structure stays, although it lost by our rule. We keep it for the mistakes it catches and not for its cost.

Seven pieces of work, S31 to S37, joined the plan for the move. S34 is to refuse a failure without its sentence, and to
let one line register a request. S35 is to let a feature leave as a whole. When this was written, S34 was not done. Once
it is, `pnpm typecheck` should fail on a misspelt failure code, and our results on that point no longer hold. A day later
the same changes were [tried again after repairs](2026-12-25-architecture-change-trial-repeated.md).

## What this does not show

- What another author would need. One agent wrote both sides, with one run for each change, and it also chose the
  mistakes to plant.
- Other kinds of requests. All of these only fetch something. None changes anything, and none sends a stream. The
  requests in the tests of merging and growing were stubs or copies.
- Windows, a browser or the running app. We tried none of them.
- How close this is to real work. The last ten changes made in the new structure add no feature.
- A reliable count of names. No list stands behind it.

## Details

**Time of the checks.** The report gives 52 s for the new read and 31 s for the old, but these belong to different facts.
For the same fact, the first took 52.0 s in the new structure and 53.4 s in the old. The second took 42.1 s in the new,
with one rule still failing, and 31.1 s in the old.

**Checks with 120 more requests.** The rules of the new structure took 10.8 s before and 10.9 s after. The types for the
page took 2.7 s both times. The old structure fails these rules, because its list may only shrink.

## Sources

- The local archive of the trial, which is not public: `protocol.md`, `times.tsv`, `trips.txt`, `plant.py` and the logs of
  its runs.
- Its local commits, `be92d767c7` to `a62eb1e0d6`, and `126579a31e` for the removal. We counted lines, files and conflicts
  again from these.
- The report of the trial, for the names, the generated lines, the counts of 4 and 2, and the last ten changes.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

Text CC BY 4.0; code MIT.

Follow-up (2027-01-02): the same changes were tried again a day later, after repairs [newer post](2026-12-25-architecture-change-trial-repeated.md).

Reworded (2027-01-02): the first version is in the repository's history.
