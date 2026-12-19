---
title: "A release builds and checks each thing once"
doc_type: improvement
status: current
area: release
date: 2026-11-18
result: "one build of 117 s and two type checks of 109 and 100 s are gone"
---

# A release builds and checks each thing once

## The problem

Making the Mac release built the screens twice, 149 and 117 s. The app shipped the second build,
which the test before it had never seen. Both builds checked all types again, 109 and 100 s,
although a release can only start from a state where that check had passed.

## What we did

The app takes the build that was tested. The type check is skipped in exactly the two steps where an
earlier required check covers it, and a test holds that it is skipped nowhere else. The workflow is
`.github/workflows/release-macos.yml`.

## What it saved

The times above are from one release, v2.2.2. The next release was not measured as a whole in these
commits.

## What we compared it with

No other way was recorded.

## What it can miss, and when to go back

If the required check before a release is ever removed, the skip becomes wrong. The test names both
places for that reason.

## Where the idea came from

Our own reading of one release's log.

## Commits or pull requests

Commits `ff7942f12b` and `8342849cfd`.
