---
title: "Main keeps merging while a release is being made"
doc_type: improvement
status: current
area: process
date: 2026-12-20
result: "main had stood still about 57 minutes a release (v2.17.6 to v2.17.10); now it does not, not yet measured on a release"
---

# Main keeps merging while a release is being made

## The problem

A release could take only the newest state of main, so nothing could be merged from the version
merge until the release ended. Over v2.17.6 to v2.17.10 main stood still about 57 minutes a
release, 211 minutes on 2026-12-19. Five of the ten versions v2.17.1 to v2.17.10 were made again,
and each one made again took whatever main had gained meanwhile.

## What we did

The release takes a tag on any commit main had: one on main's first-parent history that contains
the newest published release and has the same workflow files as main. It is still started from
main, and main's code checks the tag before anything from the tag runs. Every later step builds
that commit, so merges go on while it runs. Only one release runs at a time. The command that
merges no longer waits for a release, and the code that made it wait is deleted.

Since 2026-12-29 the release takes the prepared commit itself: the exact head of the version branch,
once main merged it. Before, it took the merge commit, whose files are the prepared ones only when
nothing else landed in the 1 to 2 hours of preparation; any other merge voided finished checks and
builds. `scripts/desktop-release/check-macos-release-source.mjs` holds the rule, and `pnpm
desktop:release` does the steps in order and goes on where it stopped.

## What it saved

Not measured on a release yet. Each `pnpm pr:land` now writes where its minutes went to
`atlas/landings.jsonl` in the common Git folder, so the next releases show it.

## What we compared it with

The wait before it (the previous file in this list). Starting the release from the tag would make
the signed record name the released commit, but anyone who can push a tag would then reach the
signing machine.

## What it can miss, and when to go back

A change to the workflow files after the tagged commit refuses that version; the next one takes it.
The released commit was never main's own head and lacks what merged meanwhile. A workflow change landing while a release runs has not been tried against GitHub's refusal
that once stopped v1.5.0.

## Where the idea came from

Release from a known-good commit instead of the newest one, as release branches do, without a
second branch.

## Commits or pull requests

The commits that delete `release-hold.mjs`, the decision of 2026-12-20 that narrows (63), and the
decision of 2026-12-29 that admits the prepared commit.
