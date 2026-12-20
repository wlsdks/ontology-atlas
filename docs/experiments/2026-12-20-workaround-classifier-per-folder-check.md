---
title: Aggregate accuracy passed; one folder counted 50, not 37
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

# Aggregate accuracy passed; one folder counted 50, not 37

## Question

Is a workaround classifier that clears its precision and recall bars also
right place by place? Not at first: it scored 0.954 precision and 0.924
recall on hand-labelled timer calls, above the 0.90 and 0.80 bars, yet
counted 50 workarounds in the change-briefing folder, where a hand audit
found 37. A per-folder criterion caught the 13-line overcount; after the fix
the folder matched the audit line for line.

## Why it mattered

The workarounds lens ranks places in the code by how many workarounds they
hold, so a count that is right in total but wrong in one place ranks that
place wrongly. The lens's spec set two separate criteria: aggregate precision
and recall against an audit, and, at a pinned commit, the change-briefing
folder ranking with exactly 37.

## Method

An earlier audit labelled the 349 raw timer calls in the app's non-test
source at one commit, each as a patch of one of five classes, legitimate,
or unsure. The classifier was scored against those labels; unsure calls and
calls marked out of scope were left out. A later audit labelled 160 calls
of shared timing helpers the same way. A third fixture holds every `.catch`
handler, empty `catch` and lint-disable comment at that commit, with the
shape the definition gives each.

Criteria, fixed in the build plan before the classifier was built:

1. Precision at least 0.90 and recall at least 0.80, every disagreement
   printed.
2. At the pinned commit, the change-briefing folder holds exactly the audit's
   37 lines and the library folder's workarounds belong to its concept.

Test files were excluded from counting by the lead's decision.

Environment (full map in the frontmatter): Apple M5 Pro, 18 cores, 48 GB,
macOS 27.2.1, Rust 1.100.0, read on 2026-12-20; `base_commit` is the audit's
pinned commit. Load, sessions and agent effort were not recorded.

## Results

**Aggregate.** Both sets cleared the bars:

| Set | Precision | Recall |
|---|---|---|
| Raw timer calls | 0.954 | 0.924 |
| Raw and helper calls together | 0.919 | 0.902 |
| Bar | 0.90 | 0.80 |

Three of the five timer shapes were weak on recall: waiting for layout 0.43,
waiting for a store 0.33, retrying over frames 0.

**Catches and lint-disables.** At the pinned commit the classifier counted
124 swallowed rejections, 8 empty catches and 59 lint-disables, and agreed
with the definition on every hit of the syntax fixture. Their precision as
real patches was not measured.

**Per folder.** The change-briefing folder counted 50 against the audit's 37,
an overcount of 13 lines (about 35%). The cause: a handler that defers a
focus was counted where it was written and again at each event-handler site
that named it, as if each site were a helper call. After the fix, a handler
counts once, where the deferral is written; the folder matched the audit line
for line at 37, and the pinned-commit test passed.

Why the aggregate missed it, read in the committed audit test: precision and
recall are scored only over lines the audit labelled. An extra count at an
unlabelled line, such as a site that only names the handler, never enters
either figure.

## What we changed

The classifier counts a handler once. A crate test now pins the
change-briefing folder to the audit's 37 lines, and the pinned-commit test
holds the ranking. Both live on the lens's integration branch; neither had
reached main when this was written.

## What it does not show

- **The aggregate figures' timing.** The lead's facts give 0.954/0.924 and
  0.919/0.902 without saying whether they were read before or after the fix.
- **Other folders.** Only one folder has a hand audit to match; an overcount
  of the same kind elsewhere would pass both criteria.
- **Precision of the catch and lint-disable shapes.** They match the
  definition, which is not the same as being patches.
- **The weak shapes.** Recall of 0.43, 0.33 and 0 stays as measured; no
  change here addressed it.
- **Test files,** left out by decision, not measured.
- **One audit at one commit;** the same team labelled the data, built the
  classifier and wrote the tests.

## Sources

- The build plan for the lens: the criteria, the shapes and the excluded test
  files.
- The lens's spec, criteria 2 and 4 (on main).
- The crate's audit test on the integration branch: fixture sizes, bars, the
  scoring rule and the 37-line folder test with its 50-count note.
- The lead's facts: precision and recall figures, per-shape recall, catch and
  lint-disable counts, and the pinned-commit result.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
