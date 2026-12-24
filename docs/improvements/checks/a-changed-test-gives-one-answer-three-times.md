---
title: "A changed test must give the same answer three times"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "in 44 merged pull requests it would have stopped 3; of 11 known unsteady tests, run as they stood before their repair, it stops 1 and names 4 more"
---

# A changed test must give the same answer three times

## The problem

A test can lose a race on a busy machine: it answers before the page has asked, or reads a list that
has not arrived. Such a test passes on the pull request that brings it and turns red later, on somebody
else's change. Between 11 and 24 December 28 commits each repaired one. Nothing ever ran a new test
twice before it landed.

## What we did

Every Vitest or `node --test` file a pull request adds or edits runs three times at once, without a
retry. One red pass is red, and the message names the test and the command that runs it again. The
passes run at once because they slow each other, which is when these tests fail.

A new file runs its tests in mixed orders. An edited file keeps the order written, and a fourth pass
in a mixed order only reports, because its tests may have leaned on each other before this change.

The step is part of the three `Unit · Contract` jobs, so it takes no machine of its own. It handles 200
files a change and 120 s a machine. The job summary names what a limit left out, and every changed
browser spec, measurement and quarantined file. `pnpm tests:repeat-changed` runs the same here. The
proof that a quarantined test is repaired uses it too. The code is in `scripts/quality/repeat-changed/`.

## What it saved

We ran it on 44 merged pull requests (24 December, on a Mac at load 60 to 85), on at most 12 changed
files each: 257 of 870 files.

| What it said | Pull requests | Test files |
|---|---|---|
| red | 3 | 4 |
| an edited file fails only in a mixed order (a report) | 4 | 4 |
| green | 37 | |

Of the four red files, one was repaired by hand later (`aaa4253c8f`). One planted a file that its
next test found, so it needed its own order. We did not find out whether the other two are the test's
fault or the app's. No file failed all three times.

It catches a part, not most. We took 20 of the 28 repaired tests, and 11 of them still ran as they
stood before the repair:

| How the three passes ran | Unsteady tests found, of 11 |
|---|---|
| at once, in mixed orders (the rule for a new file) | 5 |
| one after another, in mixed orders | 2 |
| at once, in the order written (the rule for an edited file) | 1 |

Each was tried once, so another try may find others.

The cost was 14 s in the median and 105 s at most for each pull request here. In CI it is not measured
yet. Going by the recorded seconds of each file, one pass is under a minute of work for 48 of the 51
pull requests that changed a Vitest file.

## What we compared it with

- **Three passes one after another**: found 2 instead of 5, and took longer.
- **Mixed orders that also refuse in an edited file**: would have refused 4 more of the 44 pull requests,
  for tests that may have been that way before.
- **Browser specs in CI**: a spec takes 14 s in the median, but needs a machine of its own with 40 s of
  preparation and a build. The message gives the local command instead.

## What it can miss, and when to go back

It misses a race that three passes do not lose, a test made unsteady by a change to the app, and tests
in Rust, which wait for a change to the Windows checks. It stays while it takes less than two
minutes and does not make a pull request wait longer than its slowest other check. If the job summary
often names files the time cut off, raise the limit or take the step out.

It also blamed tests wrongly. Two that read the whole repository take 3 s alone; three passes at once on
CI met their limit of 30 s and were called unsteady. The limit now grows with the number of passes.

Many worktrees may run it at once on one Mac. Each run takes one of the shared heavy slots, so they wait
for each other, and the 120 s count from its turn. Each keeps its results in a folder of its own, and a
run that is stopped ends its passes.

## Where the idea came from

Our own reading of how large projects keep unsteady tests out:
`docs/research/2026-12-24-keeping-main-healthy-at-high-volume.md`, "Stopping flaky tests before they
land".

## Commits or pull requests

Commits `0a6226f5f4` and `21b064fce9`.
