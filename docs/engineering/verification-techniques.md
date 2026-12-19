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

### A pass is kept until something it read changes

- **Problem.** One failure repeated up to 30 minutes of browser and Rust steps that had passed.
- **What we do.** `scripts/lib/ci/kept-passes/` keeps a pass per browser spec file and per Rust
  crate, keyed by everything it can read. Timed specs, passes after a retry and files that changed
  during the run are never kept; CI reads and writes no record.
- **Measured.** Second run of one crate's tests 38 s, then 4 s; of one browser spec 23 s, then 3 s
  (2026-12-19, busy machine).
- **Compared with.** A build system such as Bazel or Nx, refused: our scripts held the keys already.
- **Can miss.** An input the key does not name: a file outside the repository, or a path put together
  while the test runs. The pull request runs the affected lanes whole, and a release everything.
- **Source.** Nx, [Skip unaffected e2e tests](https://nx.dev/docs/kb/skip-unaffected-e2e-tests).

### A step that stops answering is ended and named

- **Problem.** Three runs hung for 12 minutes, 33 minutes and over an hour: on macOS a program given
  its input by `spawnSync` can miss the end of it, and both sides wait.
- **What we do.** `spawnWithInput` gives the input as a file, and a step silent for five minutes
  (15 for a release build) is ended with everything it started.
- **Measured.** `spawnSync` hung 2 times in 180,000 runs with 9 KB of input; the helper 0 times in
  240,000.
- **Can miss.** A step that is silent for a good reason, which then carries its own limit.

### A stale helper program is rebuilt before the tests, and a missing one fails them at once

- **Problem.** A screen's test asks the app's own Rust code through a helper program. When that was
  older than its sources every question was refused, the screen kept loading, and each test waited 15
  to 30 s to fail: a run of them printed nothing for minutes and looked hung. Merging Rust work into a
  checkout was enough to cause it.
- **What we do.** `scripts/packaging/site-data.global-setup.mjs` rebuilds it first, as the MCP program
  already was. Where it was never built, the first refusal ends every later wait.
- **Measured.** The stuck run had two files left after 3 min 40 s; after a rebuild they pass in
  seconds.
- **Compared with.** A shorter limit for every test, refused: it fails good tests on a busy machine.
- **Can miss.** A source edited while the tests run.
- **Source.** Our own contract tests did this for the MCP program.

### Timing tests run when they are named

- **Problem.** A test that compares two processor times ran among thousands of others in any run of a
  folder, and failed two times in four on a busy Mac with nothing wrong.
- **What we do.** The `perf` project joins a run started here only when the command names the file or
  the project. CI measures on every change, in a job of its own.
- **Compared with.** A wider allowed ratio, which would let the slowdown through that the test is for.
- **Can miss.** A slowdown until the pull request's own run.

### The Mac's graphics chip draws for browser tests

- **Problem.** Headless Chromium drew WebGL on the processor, which every map spec pays for.
- **What we do.** `--use-angle=metal` on a Mac outside CI (`playwright.config.ts`).
- **Measured.** Six map specs, two runs each way in turn: processor time 326 and 326 s, then 228 and
  213 s; elapsed 248 and 253 s, then 243 and 233 s; all 18 tests passed each time.
- **Can miss.** A picture that differs between a Mac and CI. The release run is CI's.

### Map motion is played on a simulated clock, without a browser

- **Problem.** Map specs are 43 % of browser time, and most of that is waiting for motion to finish.
- **What we do.** `flat-motion/`, `hex-motion/` and `neural-motion/` in `src/widgets/ontology-map/ui/`
  mount the real map with the real Rust layout, step a clock by hand and read every frame's drawing
  calls, or on Neural its pose. Each browser spec keeps one journey with a real mouse.
- **Measured.** Four specs, browser time 220 s, then 45 s, with 8 to 20 s of simulation in its place.
  Eleven planted faults: the simulation caught all eleven, the old specs ten (2026-12-19). Seven more
  specs: 422 s, then 91 s, with 32 s of simulation; of 27 planted faults the simulation
  caught all, the old specs 25.
- **Compared with.** Faster real-time specs; picture comparison, refused because results differ by
  machine.
- **Can miss.** Real fonts, dropped frames and the browser's own drawing, every pixel WebGL paints
  on Neural, and a panel whose recorded place has gone stale; the journeys and the release run cover those.
- **Source.** [Flutter](https://github.com/flutter/flutter/blob/master/packages/flutter_test/lib/src/mock_canvas.dart),
  [FoundationDB](https://apple.github.io/foundationdb/testing.html),
  [TigerBeetle](https://tigerbeetle.com/blog/2023-07-11-we-put-a-distributed-database-in-the-browser).
  Read for the idea; no code was taken.

### A sweep opens one folder and walks the app's screens without reloading

- **Problem.** A check of contrast, accessibility, focus or width loaded the page again for every
  screen, and hover checks pointed at the same rail controls on every one of them.
- **What we do.** `visitInApp` (`tests/e2e/navigate-in-app.ts`) moves the open app to the next screen and
  waits for the router to be done. The hover check skips a control whose tag, ancestors and resting
  colours it already hovered. The website's pages are resized through every width from one load.
- **Measured.** One page load 370 ms a screen, one move 190 ms, with the same content on every screen.
  Hover 49 s, then 31; accessibility 27, then 11; contrast 18, then 7; widths 53, then 20; focus 8,
  then 2. Eight planted faults: the new versions caught every one the old ones did (2026-12-19, one
  run before and the mean of three after, busy machine).
- **Found on the way.** Four specs read the website's pages in the app's folder, which answers with
  "not found"; `site/website-page-fit.spec.ts` now reads the real ones. The language sweep's check for
  sideways scrolling could not fail; it now reads `body.scrollWidth`.
- **Compared with.** A page that mounts named states, refused below.
- **Can miss.** A fault that shows only after a fresh load of one address, and a hover rule that depends
  on the screen and touches only a repeated control. Return to a load per screen if one gets through.

### A fix's test must fail on the code before the fix

- **Problem.** A test written together with its code can pass without proving anything.
- **What we do.** `pnpm tests:fail-first` runs the new cases of each `fix:` commit on the commit before
  it, and `pnpm review:facts` shows which of them pass there too.
- **Measured.** 29 merged fixes: 12 had a new case that also passed on the old code. Median 10 s a fix.
- **Compared with.** A coverage target, which says a line ran and not that anything checked it.
- **Can miss.** Rust and browser tests, which it lists and does not run; a feature, which has no
  earlier behaviour. It reports and blocks nothing.
- **Source.** [Meta](https://engineering.fb.com/2026/10/29/security/catching-bugs-before-they-land-jittestings-human-on-the-loop-approach-at-full-scale/).

### A passed step prints one line, a failed one its cause

- **Problem.** One whole local run printed 1.3 MB, and a reader, person or agent, searched it for the
  one line that mattered.
- **What we do.** `scripts/lib/ci/step-output.mjs` starts at the place where each runner names its
  failures, prints at most 101 lines and the path of the whole output. Tests that passed on a retry
  are still named. `ATLAS_FULL_OUTPUT=1` prints everything as it comes.
- **Measured.** A planted failure among six steps: 3.6 KB for the whole run (2026-12-19).
- **Compared with.** Each runner's own quiet reporter, refused: seven runners have seven, and the
  whole output would be lost.
- **Can miss.** A warning in a step that passed. The lint and type checks fail on warnings by
  themselves.
- **Source.** [Spotify](https://engineering.atspotify.com/2025/12/feedback-loops-background-coding-agents-part-3).

### A change that weakens a check is named to its reviewer

- **Problem.** The shortest way to a green run is to change the check, and a reviewer of 300 files
  does not see it.
- **What we do.** `pnpm review:facts` lists cases that are gone, tests and rules switched off, allowed
  lists that grew, expected numbers that moved, and a gate edited beside product code.
- **Measured.** On this branch's 334 files it named 46 places, the moved numbers with their old and
  new value (2026-12-19).
- **Compared with.** A contract that fails on them, refused: most are right, so it would be
  overridden by habit.
- **Can miss.** An assertion replaced by a weaker one of another shape.
- **Source.** [Anthropic](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/).

### A heavy step takes a share of the cores

- **Problem.** Every runner starts a process per core, so two heavy steps at once filled the Mac twice
  and its fans ran. One crate's tests alone used 11 of 18 cores.
- **What we do.** `scripts/lib/heavy-slots.mjs` runs two heavy steps at most, gives each half the cores
  and a lower priority than the person's own programs. A Vitest or Rust run started by hand takes the
  same share.
- **Measured.** Who used the processor, read every 5 s for 17 minutes with four sessions at work: 28 %
  of the time over 9 of 18 cores, and in 30 of 57 such moments one Vitest run by hand, 13 cores at its
  highest. The cost: 6,128 tests took 68 and 80 s on 9 workers, 63 and 39 s on 17, with the same
  processor time (2026-12-19, load 23 to 30).
- **Compared with.** One step at a time, refused: two at once finish 8 to 14 % more a minute.
- **Can miss.** A test that fails only under a full machine; CI runs without the limit.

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

### A new worktree starts with the third-party crates another one compiled

- **Problem.** Agents make worktrees by the dozen, and each compiled every third-party crate again
  before it reached our own code.
- **What we do.** The `post-checkout` hook runs `scripts/worktrees/seed-rust-crates.mjs` when
  `git worktree add` makes a folder. It clones, copy on write, the packages `Cargo.lock` takes from a
  registry, from the worktree that has the most of them and was built by the same compiler. Cargo's
  own locks are held while that worktree is read, and the clone appears in one rename or not at all.
- **Measured.** The whole workspace's test build, three alternated pairs on a busy Mac: processor time
  633, 596 and 660 s from empty, 411, 432 and 459 s seeded, a third less each time. The wait was 110,
  211 and 134 s, then 60, 57 and 172 s; the last pair shows what other work does to one run (load 15
  to 54, 2026-12-19). The hook adds 3 to 5 s with load up
  to 41; once, with two builds starting beside it, 13 s.
- **Proved.** `pnpm worktrees:prove-seeding` plants a fault in a workspace crate of a donor and builds
  it after the other worktrees were checked out, seeds one, and deletes the donor. The seeded worktree
  and an empty one each passed the same 4,245 tests and built the app's program (2026-12-19).
- **Compared with.** Cloning the whole folder: Cargo 1.100 judges a workspace crate by modification
  times, reported nothing to build and ran the donor's code. One shared folder, refused below. The
  release build of the `site-data` program, left out: over four alternated pairs its processor time fell
  from a median of 264 to 205 s, and the wait did not, because the final link of the whole program as
  one unit decides it.
- **Can miss.** A build script that writes its own folder into its output in a form we do not see. We
  leave out every script run whose output holds that path, which today is `tauri`'s list of permission
  files. A build that fails on a path of another worktree is the sign: delete `src-tauri/target`, and
  set `OATLAS_SEED_WORKTREES=0` until it is understood.
- **Source.** The idea is [Next.js](https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopackSeedCacheFromWorktree)
  seeding a worktree's cache and [mbx](https://github.com/jdx/mr-boxington) (MIT) reusing Cargo's output
  across worktrees; no code was taken. Why workspace crates stay out: Cargo issues
  [16642](https://github.com/rust-lang/cargo/issues/16642) and
  [17312](https://github.com/rust-lang/cargo/issues/17312).

### Build output goes when nothing uses it, not when it is old

- **Problem.** A worktree's build folder reaches 5 to 70 GB, because Cargo keeps every unit it ever
  built. Cargo does not record that it used one either, and macOS does not update a file's access time
  on each read, so deleting by age removes the crates every build still depends on.
- **What we do.** `pnpm worktrees:prune-builds` keeps what was built in the last seven days and, through
  the fingerprints Cargo writes, everything that was built against. It lists the rest and removes it
  only with `--apply`, under Cargo's locks, and only in this clone's worktrees.
- **Measured.** The main checkout, 70 GB: 1,000 folders with 19.4 GB are listed in 9 s. Tried on a
  worktree whose units were all dated 18 days back before one build: 1,504 of 1,671 went, and the next
  build compiled nothing (2026-12-19).
- **Compared with.** `cargo clean`, which makes the next build a cold one; Cargo's own collector, which
  covers its download cache and not a build folder.
- **Can miss.** A worktree nobody built for a week is emptied, and its next build is a cold one. Space
  that cloned files share returns only when the last copy goes, so the disk may gain less than listed.
- **Source.** Cargo, [build cache](https://doc.rust-lang.org/cargo/reference/build-cache.html).

## Next

| Technique | Why it waits | Idea from |
|---|---|---|
| Map states as files, opened one after another on one page | Needs the reset rules between two states | [MapLibre](https://github.com/maplibre/maplibre-gl-js/blob/main/test/integration/render/render.test.ts) |
| A history of each test's time and verdict | Feeds the two below | [Google](https://research.google/pubs/taming-google-scale-continuous-testing/) |
| Choose browser specs by the modules they were seen to run | Needs the history, to show what it would have missed | [Shopify](https://shopify.engineering/spark-joy-by-running-fewer-tests), [Adyen](https://www.adyen.com/en_SG/knowledge-hub/test-selection-at-adyen) |
| Small deliberate faults in changed lines of the crates that write notes | Adds time; runs on GitHub and blocks nothing | [Google](https://arxiv.org/abs/2102.11378) |
| Depth of review set by computed risk | Needs a baseline of what reviews find | [Meta](https://arxiv.org/html/2605.30208), [Cloudflare](https://blog.cloudflare.com/ai-code-review) |

## Refused

| Technique | Why not here |
|---|---|
| A page that mounts each named state of a panel, as [VS Code](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/test/browser/componentFixtures/) does | The language sweep it was meant for took 23 s, not the recorded 390, which was from before 12 December. Moving to a real screen costs 0.19 s, so it would save 2 to 5 s a spec and need a second entry, its states and a guard on the bundle. Look again for a state no route can reach, or once arriving on the screens costs a spec over 30 s |
| Bazel, Buck or remote execution | Pays across many machines; it would replace a working build for one Mac |
| A learned model that picks tests | Needs a long history of failures this project lacks |
| Deleting tests that never failed | A study of real builds found reduced suites missed the fault in [up to 52 % of failed builds](https://mir.cs.illinois.edu/gyori/pubs/issta18.pdf) |
| Moving the heavy Rust tests to the night, as [SQLite](https://sqlite.org/testing.html) does | Measured first: of 3,424 tests in 1,287 test-seconds, 3,233 take under a second, and the four slowest walked 50,000 files on disk. Those vaults are in memory now. What is left over 10 s protects saving, killed index builds and Git, the faults that must never wait for a night |
| Retrying browser specs on this machine until they pass | Hides the instability it meets |
| One Cargo target folder for all worktrees | Branches can use each other's build output ([16642](https://github.com/rust-lang/cargo/issues/16642), [17312](https://github.com/rust-lang/cargo/issues/17312)) |
| Giving a new worktree another one's type-check record | From a worktree on the same commit the first `pnpm typecheck` fell from 7.0 to 10.2 s to 3.2 to 3.7 s; from one that had moved on, 4.6 to 8.3 s against 4.7 to 8.6 s. `tsc -b` also trusts a file older than the record without reading it: a planted error in one passed until the record was dated back |
| Node's compile cache for the check runner's programs | 19 steps, each run four times with and without, in turn: 15.7 and 15.6 s. `pnpm` already caches its own code and our scripts are small. One folder for all worktrees shares nothing, because an entry is named by the path from the folder to the file |
| Frames as fast as the machine can | Seven of our files took 252 s in place of 155 to 164, and four tests failed |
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

The projects, posts and papers above are read for the method. No part of
them is in this repository.
