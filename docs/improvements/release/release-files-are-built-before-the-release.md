---
title: "The files of a release are built before it and taken with proof"
doc_type: improvement
status: current
area: release
date: 2026-12-19
result: "expected: 10 to 13 minutes in place of 80; no release has used it yet"
---

# The files of a release are built before it and taken with proof

## The problem

Version 2.17.5 took 80 minutes from its start to its publication. The Mac app waited 16.6 minutes
for a machine and was then built for 29. All of it happened after the version was fixed, from files
that had been ready for an hour.

## What we did

`pnpm desktop:release-prepare` builds the files earlier, on the branch of the new version. The
release takes a file only if two things hold. The built state has exactly the same Git tree, which
names every source, tool version and workflow. And GitHub's signed record names the workflow, the
commit and the run that built it. A building job may report only the files it builds. Checks that
already passed on the same tree count too.

## What it saved

Expected, not measured: 10 to 13 minutes without the approval by a person, from the times of one
earlier run. Measured is only the refusal (2026-12-19): on the real installer of 2.17.5 the check
accepted the right commit and refused another commit, another workflow and one changed byte. 17
faults planted in the script that takes the files, 6 in what the jobs report and 28 in the workflows
were refused.

## What we compared it with

A build store that the release reads, refused: any job on main can write to it. The same commit in
place of the same tree, refused: the merge makes a new commit each time. The faster way of linking,
left for a decision of its own since it changes the program (one run each): the app 504 s in place
of 681 and 55.2 MB in place of 52.1.

## What it can miss, and when to go back

A build step that downloads something without a fixed version can give another result from the same
tree. One more merge after the preparation makes it useless.

## Where the idea came from

[SLSA build provenance](https://slsa.dev/spec/v1.0/provenance) and [GitHub artifact
attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations).

## Commits or pull requests

Commits `36762862dc`, `5e8dd59f82` and `a7f1427c4e`.
