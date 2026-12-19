---
title: Verification techniques, and why each was chosen
doc_type: runbook
status: current
area: process
---

# Verification techniques, and why each was chosen

Read this before you add, replace or drop a way of checking a change. It keeps, for each technique,
the problem it answers here, what it was compared with, what it saved when measured, what it can
miss and where the idea comes from. The order of the work and its targets are in
[`2026-12-19-fast-verification.md`](../specs/2026-12-19-fast-verification.md).

## Rules for adding one

1. **Ideas only.** Nothing here is copied from the sources: no code, configuration, text or
   picture. Code adapted from elsewhere follows [`third-party-code.md`](third-party-code.md) and is
   named there, not here.
2. **A tool must be open source** under a licence that page allows, read in the tool's own
   repository. Write the licence in the table below in the same change.
3. **Say what was measured and what is expected.** A source's figure is the source's; ours is one we
   ran. An entry stays **expected** until our own run replaces the estimate.
4. **Show that it can fail.** A technique that replaces a check is accepted only when planted faults
   the old check catches are caught by the new one.
5. **Keep what it can miss,** and the sign that would make us return to the old way.

## In use

### A slow check runs once for parallel work

- **Problem.** One change was checked by its worker, by the lead and when it joined the integration
  branch: 14.8, 8.1 and 5.3 minutes for the same files on 2026-12-19.
- **What we do.** `--slice` runs the light checks; `pnpm integration:pr` runs the slow ones once on
  the joined tree (`leftForIntegration`, `scripts/lib/ci/check-steps.mjs`).
- **Compared with.** Running everything per slice (the state before); running nothing per slice,
  refused because a type or lint error would then be found after the join.
- **Can miss.** A slow check's failure is found later, and one of several slices caused it.
  Return to per-slice runs for a class of failure that keeps arriving late.

### Browser specs that read a screen at rest run side by side

- **Problem.** Every measurement spec ran alone because some of them sample frames.
- **What we do.** 22 of 64 files that sample no time run in the `post-merge-untimed` project.
- **Measured.** 86 tests whose own times add up to 293 s finished in 129 s on four workers, all
  passing, with other work on the machine (2026-12-19, one run).
- **Compared with.** Playwright's lock for one exclusive test, which our version does not have; an
  upgrade is separate work.
- **Can miss.** A spec whose reading does depend on load becomes unsteady. Move it back to the timed
  list, never add a retry.
- **Source.** Playwright, [Parallelism](https://playwright.dev/docs/test-parallel).

### Rust tests run in one process each, side by side

- **What we do.** `cargo-nextest`, pinned in `src-tauri/.config/nextest.toml`.
- **Compared with.** `cargo test`, which runs one test program after another.

### No doc-test build where there is no doc-test

- **Problem.** After the Rust tests, each job compiled every library again for `cargo test --doc`
  and ran nothing: the one example it listed, in generated data, is marked to be skipped.
- **What we do.** Every library says `doctest = false` and no job runs the step. A doc code block
  that rustdoc would compile is refused (`rust-doc-tests.contract.test.ts`), so an example cannot
  look tested while nothing compiles it.
- **Compared with.** Keeping the step for an example added later, which costs every run; a fast
  check that reads the comments costs under a second.
- **Measured.** The step took 50 to 66 s of the Windows job and 48 to 66 s of the macOS job in four
  runs of 2026-12-18 and 19. On this Mac, after the tests' own build, 8.7 and 4.6 s.
- **Can miss.** An example a macro writes into a doc attribute is not read. A crate that wants
  doc-tests leaves the list and gets its step back.
- **Source.** Cargo, [target settings](https://doc.rust-lang.org/cargo/reference/cargo-targets.html).

### The app library is built in the one form the desktop uses

- **Problem.** Each build of the app's library also wrote a static and a dynamic library, the forms
  a phone app loads. There is no phone app, and nothing read them.
- **What we do.** `crate-type = ["rlib"]` in `src-tauri/Cargo.toml`.
- **Compared with.** Keeping all three, the project template's default; a faster linker, which is not
  needed once there is nothing extra to link.
- **Measured.** After touching `src/lib.rs`, four `cargo build --lib` runs of each, alternated on a
  busy Mac (2026-12-19): 5.4 to 9.9 s before, 3.8 to 5.5 s after. Each build rewrote 4.4 GB of files
  before and 1.2 GB after; for the whole program, 4.8 and 1.7 GB.
- **Can miss.** A tool that loads the library from outside the program. A phone app would need both
  forms back.
- **Source.** Tauri, [project structure](https://v2.tauri.app/start/project-structure/), and Cargo,
  [crate types](https://doc.rust-lang.org/cargo/reference/cargo-targets.html#the-crate-type-field).

### The Windows tests run on three machines

- **Problem.** The Rust test job on Windows was the longest of a pull request: 1,090 s in run
  50441913770, of which 617 s ran 2,841 tests and 228 s built them.
- **What we do.** nextest gives each test to one of three machines by the hash of its name, and the
  job `Test Rust on Windows` passes only when all three did. Temporary files go to the D: drive,
  where the checkout is, rather than the system disk.
- **Compared with.** One machine that builds an archive for the others, which waits for a build and
  an upload before any test starts; splitting by crate, uneven because the app holds a quarter of
  the time; one machine with the tests of fewer crates, which the plan already selects.
- **Expected.** About 620 s for the longest part. By that run's times, the parts hold 960, 672 and
  748 of its 2,391 test-seconds. Each part still builds every test program, so three machines work
  for about 28 minutes where one worked for 18. Whether D: is faster is not measured yet.
- **Can miss.** A test that fails only beside one now in another part, and one that relies on the
  temporary folder being on another drive than the checkout. Return to one machine when the build,
  not the tests, is most of a part.
- **Source.** nextest, [partitioning](https://nexte.st/docs/ci-features/partitioning/); GitHub,
  [the runner's drives](https://github.com/actions/runner-images).

### A debug build keeps lines, not types

- **Problem.** Every worktree keeps a build folder of many gigabytes, and each build after an edit
  rewrote over a gigabyte, much of it facts only a debugger reads.
- **What we do.** `[profile.dev]` has `debug = "line-tables-only"`, for local builds, tests and CI
  alike: a backtrace still names the function, file and line. `CARGO_PROFILE_DEV_DEBUG=full cargo
  build` gives one build with everything, from its own set of compiled dependencies.
- **Compared with.** Full debug information, the default; none, which takes the lines out of a
  failed test's backtrace.
- **Measured.** What one build of the program leaves went from 3,187 to 2,545 MB. A touched
  `src/lib.rs` rewrites 1,213 and then 798 MB for the library, 1,651 and 1,218 MB for the program,
  691 and 673 MB for its tests. Time did not change: 2.9 to 5.0 s and 2.8 to 3.9 s for the library,
  four alternated runs each on a busy Mac (2026-12-19). CI already had this setting.
- **Can miss.** Nothing a test reads. A debugger shows no variable until a full build is asked for.
- **Source.** Cargo, [profile settings](https://doc.rust-lang.org/cargo/reference/profiles.html#debug).

### A large test vault is held in memory

- **Problem.** The tests that hurt a graph walk wrote 272,000 small files into each worktree's
  build folder and read them in every run. On Windows they took 394 of 2,391 test-seconds, one of
  them 110 s, though compiling and answering took under 0.2 s of a 50,000-note vault.
- **What we do.** A test vault of 1,000 files or more is held in memory by `MemoryFolder`, the type
  the app already reads its bundled example through, so the vault walk, the cache and the reading of
  a note's text are the same code. Smaller vaults stay on disk, and one test asks every whole-graph
  operation of the same 500 files both ways and expects equal answers and equal read counts.
- **Compared with.** A constructor only tests can reach, which would skip the reading code; smaller
  vaults, which would no longer show a walk that grows with the graph; keeping the files between
  runs, the state before, which a cache that emptied the folder once broke.
- **Measured.** The 13 tests took 31.7 s when they wrote the files and 14.2 to 15.2 s with them
  kept; held in memory, 7.2 to 8.3 s with the new test beside them, alternated on a busy Mac
  (2026-12-19). A fault planted in each of the three files' subjects (twice the search budget, a
  neighbour list without its limit, a similar-notes list without its limit, a body read twice) fails
  it, as it did before.
- **Can miss.** A file system that is slow or wrong with 50,000 files in one folder; the index's own
  tests still write 10,000 and 20,000.
- **Source.** Our own `confined-files`; SQLite's in-memory file layer is the same idea
  ([testing](https://sqlite.org/testing.html)).

## Being built

Each moves up with its own measurement, or is removed with the reason.

| Technique | Problem here | Compared with | Expected | Can miss | Idea from |
|---|---|---|---|---|---|
| Keep a pass per browser spec file and per Rust crate, keyed by everything it reads | One failure repeats up to 30 min of passed work | A build system such as Bazel or Nx, refused: our scripts hold the keys already | About 1 min to recheck a fixed spec | An input the key does not name; unknown input therefore runs | [Nx](https://nx.dev/docs/kb/skip-unaffected-e2e-tests) |
| End a step that stops answering; give input so a child process cannot wait forever | Three runs hung for 12 min, 33 min and over an hour | Longer time limits, which only hide it | No hung run | A step that is silent for a good reason; it carries its own limit | Our own logs |
| Play map motion on a simulated clock with a recorded canvas | Map specs are 43 % of browser time | Faster real-time specs; picture comparison, refused because results differ by machine | 34 min a day for the first four files, 75 for half the map specs | Real fonts, dropped frames, the browser's own drawing; one short journey stays | [Flutter](https://github.com/flutter/flutter/blob/master/packages/flutter_test/lib/src/mock_canvas.dart), [FoundationDB](https://apple.github.io/foundationdb/testing.html), [TigerBeetle](https://tigerbeetle.com/blog/2023-07-11-we-put-a-distributed-database-in-the-browser) |
| A fix's new test must fail on the code before the fix | A test written with its code can pass without proving anything | A coverage target, which says a line ran and not that anything checked it | Trust, not time | A feature with no earlier behaviour | [Meta](https://engineering.fb.com/2026/10/29/security/catching-bugs-before-they-land-jittestings-human-on-the-loop-approach-at-full-scale/) |

## Next

| Technique | Why it waits | Idea from |
|---|---|---|
| Heavy tests after the merge on GitHub's machines, a red one blocking the release | Needs the list of tests that protect data, which stay on changes to their code | [SQLite](https://sqlite.org/testing.html), [Rust](https://rustc-dev-guide.rust-lang.org/tests/ci.html), [Kubernetes](https://github.com/kubernetes/community/blob/master/contributors/devel/sig-testing/e2e-tests.md) |
| A history of each test's time and verdict | Feeds the two below | [Google](https://research.google/pubs/taming-google-scale-continuous-testing/) |
| Choose browser specs by the modules they were seen to run | Needs the history, to show what it would have missed | [Shopify](https://shopify.engineering/spark-joy-by-running-fewer-tests), [Adyen](https://www.adyen.com/en_SG/knowledge-hub/test-selection-at-adyen) |
| Small deliberate faults in changed lines of the crates that write notes | Adds time; runs on GitHub and blocks nothing | [Google](https://arxiv.org/abs/2102.11378) |
| Depth of review set by computed risk | Needs a baseline of what reviews find | [Meta](https://arxiv.org/html/2605.30208), [Cloudflare](https://blog.cloudflare.com/ai-code-review) |

## Refused

| Technique | Why not here |
|---|---|
| Bazel, Buck or remote execution | Pays across many machines; it would replace a working build for one Mac |
| A learned model that picks tests | Needs a long history of failures this project lacks |
| Deleting tests that never failed | A study of real builds found reduced suites missed the fault in [up to 52 % of failed builds](https://mir.cs.illinois.edu/gyori/pubs/issta18.pdf) |
| Retrying browser specs on this machine until they pass | Hides the instability it meets |
| One Cargo target folder for all worktrees | Branches can use each other's build output |
| Merging first and correcting later | A defect here can damage a person's files, which no correction restores |
| Staged rollout in place of checks | Atlas collects nothing silently, so nothing would report a bad stage |

## Tools and their licences

Read in each tool's repository on 2026-12-19. None ships inside the app; they run while developing.

| Tool | Licence | State |
|---|---|---|
| [Playwright](https://github.com/microsoft/playwright/blob/main/LICENSE) | Apache-2.0 | in use |
| [Vitest](https://github.com/vitest-dev/vitest/blob/main/LICENSE) | MIT | in use |
| [cargo-nextest](https://github.com/nextest-rs/nextest) | Apache-2.0 or MIT | in use |
| [cargo-mutants](https://github.com/sourcefrog/cargo-mutants/blob/main/LICENSE) | MIT | candidate |
| [sccache](https://github.com/mozilla/sccache/blob/main/LICENSE) | Apache-2.0 | candidate; its gain is measured first |

Flutter, FoundationDB, TigerBeetle, SQLite and the papers above are read for the method. No part of
them is in this repository.
