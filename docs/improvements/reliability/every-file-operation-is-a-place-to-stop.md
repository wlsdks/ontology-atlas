---
title: "An undo or a write cut short anywhere can be finished"
doc_type: improvement
status: current
area: agents
date: 2026-12-19
result: "556 wrong results over 174 stops of an undo, now none over 216"
---

# An undo or a write cut short anywhere can be finished

## The problem

An undo or a rename changes several files. Our tests stopped them only where someone had thought of
it, so nobody knew what a crash or a full disk leaves elsewhere.

## What we did

Every step that changes a file gets a number. A test stops the work at step 0, opens the folder again
as a new start would, and judges it; then at step 1, 2 and on until none is left. The program ends,
the step fails, the disk is full, or another program saves first. The numbering is
`src-tauri/crates/confined-files/src/fault_points.rs`; released programs contain no stops.

## What it saved

Wrong results on 2026-12-19, counted by the tests in the commits below:

| Path | Before | After |
|---|---|---|
| Undo | 556 over 174 stops, 83 never finishable | 0 over 216 |
| Copying notes before a turn | 64 over 141 | 0 |
| An agent's rename, merge or patch, disk full | 21 half-changed folders over 162 stops | 0 |
| That merge asked again | Refused for good | Finishes |

No stop tore a file. The tests take about 18 s.

## What we compared it with

Hand-picked stops had missed all of these. A log of intended changes would also cover a crash between
two renames; we left it out because Git holds the older text.

## What it can miss, and when to go back

- Power loss that reorders what the disk writes.
- A step that does not go through the numbering, such as the app's own note saving.
- A save in the instant between the last look at a file and its replacement.
- Windows, where these tests are only compiled.

## Where the idea came from

[A talk on testing recovery](https://ai.engineer/code/2026/talks/online-undo-button) reports that
recovery worked in 47 % of runs that had first succeeded, and that 54 % of the retries that mattered
doubled an effect. Only the idea was used; the numbering is ours.

## Commits or pull requests

`4df9e904ad`, `fbba17c752`, `1994bf1220`, `ce8041a2fe`, `baab1d8753`.
