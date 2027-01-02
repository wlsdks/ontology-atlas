---
title: Our classifier passed its accuracy test, yet counted 50 workarounds where we found 37
doc_type: experiment
status: historical
area: product
id: 2026-12-20-workaround-classifier-per-folder-check
date: 2026-12-20
subjects:
  - workaround classifier
  - Workarounds lens
method: audit
metrics:
  audit_calls_raw: 349
  audit_calls_helpers: 160
  precision_raw: 0.954
  recall_raw: 0.924
  precision_with_helpers: 0.919
  recall_with_helpers: 0.902
  precision_bar: 0.9
  recall_bar: 0.8
  recall_wait_layout: 0.43
  recall_wait_store: 0.33
  recall_retry_frames: 0
  folder_count_before_fix: 50
  folder_count_audit: 37
  folder_count_after_fix: 37
  swallowed_found: 124
  empty_catch_found: 8
  lint_off_found: 59
verdict: fixed
links:
  - docs/specs/2026-12-19-weeds-lens.md
  - decision ba95a928
  - src-tauri/crates/workaround-count/tests/classify_audit.rs (integration branch)
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus unrecorded; slices: opus unrecorded"
  ci_runner: none
  base_commit: "73cbd29c699bf2a7831f57ac5f81814ef0a8ee4a"
---

# Our classifier passed its accuracy test, yet counted 50 workarounds where we found 37

## In short

We built a program that finds workarounds in code and ranks places by how many they hold. We asked whether it is
right in each place when it is accurate over all places together. At first it was not. Measured against timer calls
that we had labelled by hand, it reached a precision of 0.954 and a recall of 0.924, both above our marks. In one
folder it still counted 50 where our list had 37.

A second test, for that folder alone, caught the error. After a repair, the folder matched our list line for line.
No other folder had such a list, so the same error elsewhere would pass both tests.

## Why we asked

Ontology Atlas is a desktop app in which people and AI agents keep one map of a codebase. One of its views marked
the places with the most workarounds. By a workaround we mean code that covers a problem instead of solving it, such
as a timer that waits in the hope that something is ready by then.

A view that ranks places needs the right count in each of them. A total can be right while one place has too many.
So we had set two separate marks, one for the accuracy over all and one for the count in a single folder.

## How we tested

We had labelled the code by hand at one commit. 349 timer calls outside the tests were each marked as one of five
kinds of workaround, as legitimate, or as unsure. Later, 160 calls of our own helpers for timing were marked in the
same way. We compared the program with these labels and left out the unsure calls and those marked as outside its
task.

A third list holds every handler of a failed promise, every empty `catch` and every comment that switches off a lint
rule at that commit, each with the kind that our definition gives it.

Two marks were fixed before the program was built:

1. Of what it calls a workaround, at least 0.90 must be one (precision). Of the labelled workarounds, it must find
   at least 0.80 (recall).
2. In the folder `change-briefing`, which held the app's screen of changes, it must count exactly the 37 lines of
   our list, and the workarounds in the folder of the app's Library screen must go to the right place on the map.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and Rust 1.100.0, on 2026-12-20. The
labels and the counts are for commit 73cbd29c69. The load was not recorded.

## What we found

### Over all timer calls, it passed

Both sets of calls are above the marks. A share of 1 would be perfect:

| Calls | Precision | Recall |
|---|---|---|
| Timer calls | 0.954 | 0.924 |
| Timer calls and helpers together | 0.919 | 0.902 |
| Mark | 0.90 | 0.80 |

Three of the five kinds of timer were found much less often than that. Recall was 0.43 for waiting until a layout is
done and 0.33 for waiting on stored state. Of the retries from frame to frame, it found none.

### In one folder, it counted 13 too many

The program counted 50 in `change-briefing`, which is about 35% more than the 37 on our list. The cause was a
function that moves the focus a moment later:

| In the code | Counted at first | Should count |
|---|---|---|
| The function, where the delay is written | Yes | Yes |
| Each `onClick={returnToChange}` that only names it | Yes, as if it were a delay of its own | No |

After the repair, such a function counts once, where the delay is written. The folder then matched our 37 lines one
by one, and the second test passed as a whole.

The first test could not have seen this. It looks only at lines that we had labelled, and a line that merely names
the function has no label. So the extra counts never entered either figure. We read this in the code of the test.

### The other kinds match our definition

In the same code the program counted 124 promises whose failure is thrown away, 8 empty `catch` blocks and 59
comments that switch off a lint rule. It agreed with our definition each time. Whether each of them really is a
workaround, we did not measure.

## What we changed

From then on, a function that defers work counted once. One new test held `change-briefing` to our 37 lines, and
another held the ranking. Neither had reached `main` when this was first written; they came there with #4772.

## What this does not show

- Only one folder had a list made by hand. If another is counted too high in the same way, both tests still pass.
- We do not know whether the accuracy over all was read before or after the repair. Our notes do not say. The extra
  counts in `change-briefing` did not enter it in either case, as told above.
- The three weak kinds stayed weak. Nothing here improved them.
- For failed promises, empty `catch` blocks and lint comments we know only that the program follows our definition.
- Test files were left out of the count on purpose, and we measured nothing there.
- All labels come from one commit. The same team made the labels, the program and the tests.

## Details

The test of the ranking changed later the same day. From then on it ran on a small repository that it made itself,
because CI fetched only the newest commit and did not have the labelled one. The other test still held the 37 lines.

## Sources

- The plan for building the program: the marks, the kinds and the decision to leave out test files. It is not
  public.
- The spec `2026-12-19-weeds-lens`, criteria 2 and 4, with its later changes.
- The test `classify_audit.rs` of the crate (a Rust package) `workaround-count`: the lists, the marks, the scoring,
  and the note on 50 and 37.
- The main session's notes, for precision, recall and the other counts. They are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
