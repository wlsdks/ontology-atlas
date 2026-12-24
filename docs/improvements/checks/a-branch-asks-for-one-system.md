---
title: "A branch asks for the one system it needs"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "about 35 machine minutes to check a branch on Windows instead of 60 to 66 (calculated)"
---

# A branch asks for the one system it needs

## The problem

Pull requests start no Windows or macOS job. Main checks those systems every four hours, and an author who
needs one sooner starts the workflow by hand on the branch. It had no choice to offer: each start ran
Windows, macOS and the app on Linux.

On 24 December 2026 this happened eight times on branches and took 566 machine minutes, reruns of lost
jobs included. In two windows of 2.2 hours that evening, runs by hand (on branches and on main) were 23
and 33 % of all machine time, second only to the checks of pull requests.

## What we did

A run by hand now takes the systems it is for:

`gh workflow run windows-beta-check.yml --ref <branch> -f systems=windows`

`macos`, `linux`, two of them, or `all` work too. On a branch without a name the run stops at its plan and
prints that command, because an author who copies the old one would start everything again. On `main` and on
a tag a run stays whole and takes no name: a release and `pnpm main:health` read those.

A run that is not whole says so in its title (`Rust Checks of windows`), so its red result is never read as
that of a whole run. The release commands ask for `all` themselves. An independent review found both needs
before the merge: without them `pnpm desktop:release-prepare` would have been refused on its version branch.

## What it saved

**Measured** in complete runs of that day, in machine minutes: Windows 35 (tests 28, comparison with the
goldens 5, lint 2), macOS 21 to 24, the app on Linux 5 to 10. A whole run without reruns took 60 to 87.

**Calculated**: a branch that needs Windows alone costs about 35 minutes instead of 60 to 66. How often
authors need only one system was not recorded, so there is no total.

## What we compared it with

- Testing only the crates a branch changed: nearly every change reaches the app, whose tests are most of
  the time, so it would save little.
- Naming single tests: it would save the tests' part, not the build's. Worth another look if branches keep
  starting many runs for one test.

## What it can miss, and when to go back

An author can name the wrong system. Main's whole run still checks all three. Go back if that run often
finds a fault on a system the author did not name.

## Where the idea came from

Adding up machine time by workflow and by what started it. The first sum was too high: GitHub lists the jobs
a rerun did not repeat a second time, and they were counted twice.

## Commits or pull requests

Branch `perf/check-one-system-by-hand`. Before it:
[one whole run checks Windows and macOS](one-whole-run-checks-windows-and-macos.md).
