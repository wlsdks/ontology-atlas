---
title: A change is checked once, and a failure costs only itself
doc_type: spec
status: draft
area: process
date: 2026-12-19
decisions: [29c6a102]
---

# A change is checked once, and a failure costs only itself

Checking a change takes longer than writing it. This spec says what the time goes to, what each
part must cost, and the order of the work. Nothing here lowers what must pass before a release.

## Measured on 2026-12-19

One 18-core Mac, several agents working in parallel worktrees, 50 check logs of the last 24 hours.

| What | Cost |
|---|---|
| All local check runs together | 965 min, of which 137 min the Mac was asleep |
| Playwright, 52 runs | 347 min; the longest 29.5 min |
| Vitest files related to a change, 83 runs | 341 min, most of it in three runs that hung |
| Desktop bridge tests; the MCP comparison | 69 min in 22 runs; 64 min in 38 runs |
| One slice's checks: for its worker, for the lead, when added | 14.8, 8.1 and 5.3 min |
| Whole browser run in GitHub Actions | 20 to 26 min |
| Longest pull request job | Rust on Windows, 16.6 min |

Four causes:

1. **The same check runs again for each reader.** The worker, the lead, the integration branch and
   the pull request each start from nothing.
2. **One failure restarts everything slow.** Unit and static steps that passed on the same inputs
   are skipped; browser and Rust steps are never recorded.
3. **Programs that wait forever.** Three runs took 33 min, 12 min and over an hour because
   `spawnSync` with `input` can leave the program and its caller waiting for each other on macOS.
4. **Heavy tests run with ordinary ones.** 4,226 Rust tests include builds killed half-way, 20,000
   notes and 50,000 concepts; nextest starts one process a core, for each of two slots.

## Targets

| After | Result within |
|---|---|
| A small fix to code a worker just checked | 1 min |
| A slice is finished | 3 min |
| A failed browser spec is fixed in its own file | 1 min, not the whole run |
| The integration branch is ready, all local checks | 10 min |
| Any step that stops making progress | named and ended in 5 min |

## Work, in order

1. **Slow steps run once for parallel work; untimed browser specs run side by side.** Built in this
   change.
2. **Nothing waits forever.** Every `spawnSync` that writes input goes through one helper that
   cannot hang, with a time limit; a step without output past its limit is ended and named.
3. **A pass is kept per browser spec file and per Rust crate.** The key hashes everything that can
   change the verdict: the spec and what it imports, the built app, its helper programs, fixtures,
   lock files, the browser and toolchain versions and the environment. An unknown input means run.
   A pass that came on a retry, one that measured time, and one whose files changed during the run
   are never kept. The release commit always has one complete run in GitHub Actions.
4. **Every failure in one round** on the integration branch; stop at once only when the build or
   the type check fails.
5. **Heavy tests run every night on GitHub's machines,** beside the whole browser run, and locally
   only when the code they protect changed. One small case of each stays on every change. A red
   heavy run names its test and its seed in `pnpm main:health` and blocks the release.
6. **The Mac stays usable:** eight test processes and eight compile jobs a slot, at lower priority,
   except specs that measure time.
7. **Review starts when a slice returns,** beside its tests; the final review reads the joins.
8. **Map motion is proven on a simulated clock,** with one short browser journey per view, and a
   fix's new test is shown to fail on the code before it.
9. **Release files are built before the tag,** and the tag publishes those files.

## Not chosen

- One Cargo target folder for every worktree: builds of different branches can use each other's
  output. A shared compile cache (sccache) is tried last, with its gain measured first.
- Nx, Turborepo or Bazel: the repository already has the keys and the store.
- Selecting tests by a learned model: it needs a history of failures this project lacks.
- Retrying local browser specs until they pass: it hides the instability it meets.

## What would prove this wrong

- A defect reaches `main` that a skipped or moved check would have caught: that check returns to
  every change, and its key is corrected.
- After items 1 to 4, the integration branch still needs over 15 min locally: the cost is in the
  tests themselves, and the next work is making them smaller rather than rerunning fewer.

## Why these techniques

[`docs/improvements/checks/`](../improvements/README.md) keeps, for each one in use, what it was
compared with, what was measured, what it can miss and its source.
[`verification-techniques.md`](../engineering/verification-techniques.md) keeps the rules for adding
one, what waits, what was refused and the licences.

## Revisions

- 2026-12-19: first draft, with item 1 built.
- 2026-12-19: simulated motion and tests that fail first added after reading how large projects
  keep verification up; sources moved to the techniques page.
- 2026-12-19: items 3 and 4 built. Measured on a loaded Mac: one crate's tests (`map-model`) 38 s,
  then 4 s; one browser spec 23 s, then 3 s.
- 2026-12-19: item 2 built, and item 5 moves from "after the merge" to the nightly run that exists
  since 2026-12-18. Next from reading how VS Code, Flutter, MapLibre and Lexical test drawn
  screens: a page that opens one named state of a panel at a time, in place of sweeps that open
  every route.
- 2026-12-19: item 8 built for the four Flat motion specs (browser time 220 s to 45 s, eleven planted
  faults caught), and item 6 built as a share of the cores and a lower priority for each heavy step.
- 2026-12-19: a passed step prints one line and a failed one its cause; a whole run printed 1.3 MB.
- 2026-12-19: item 5 is dropped. Measured on a pull request's macOS job, the heavy part was four tests
  that walked 50,000 files on disk; they walk the same vault in memory now. The other slow tests guard
  saving, killed index builds and Git, and stay on every change.
- 2026-12-19: the runs that seemed to hang had a second cause beside `spawnSync`: a helper program older
  than its Rust sources refused every question, and each test waited out its limit. It is rebuilt first.
- 2026-12-19: the page of named states is not built. The language sweep takes 23 s, not the recorded 390,
  and arriving on a real screen without a reload costs 0.19 s. The contrast, hover, accessibility,
  focus and width sweeps walk one open folder instead: 155 s of test time, then 72.
- 2026-12-19: item 9 built, not yet run on GitHub. Equality is the Git tree, not the commit, and each
  file carries an attestation the release checks. The tag also counts green manual runs of the same
  tree. v2.17.5 took 80 min from dispatch to publication; a prepared release is estimated at 10 to 13
  plus the approval, from that run's own step times.
- 2026-12-19: each technique in use moved from the techniques page into its own file under
  `docs/improvements/checks/`.
- 2026-12-19: contract tests are no longer chosen. Every change runs all of them, in CI and locally;
  the lists that chose are deleted. A choice by imports cannot see a test that reads files from disk.
- 2026-12-19: the other choices follow what is read, not kept lists: the Rust workflow starts for every
  file a crate reads, a direct merge runs all contracts on the trial merge, a unit test runs when a file
  it opens changes, and a script's test when any module on its way changes.
