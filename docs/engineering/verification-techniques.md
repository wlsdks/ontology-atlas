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
- **Can miss.** A picture that differs between a Mac and CI. The release run is CI's. With the chip
  Neural draws through WebGL and without it on canvas 2D, so a spec that reads Neural's pixels or
  strokes names its painter (`?neuralgl=off` or `=force`).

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

### Release files are built before the tag and taken by their signed provenance

- **Problem.** v2.17.5 took 80 minutes from dispatch to publication (run 50382102373). Its macOS app
  waited 16.6 minutes for a machine and built for 29, all after the tag, from files the version branch
  had held for an hour.
- **What we do.** `pnpm desktop:release-prepare` builds them on the version branch. The release takes a
  file only when the built commit has its exact Git tree, which names every source, lock file,
  toolchain pin and workflow, and when GitHub's signed record names the workflow, commit and run that
  built it. A build job may report only the files it builds, checked before anything is signed. The
  release also counts green manual CI runs on that tree, and the Windows installer is built once.
- **Measured.** On v2.17.5's real installer, `gh attestation verify` accepted the right commit and
  refused another commit, another workflow and one changed byte. 17 planted mismatches in the taking
  script, 6 in what the build jobs report and 28 in the workflows are refused. **Expected**, until a release has used it: 10 to 13
  minutes from dispatch to publication without the approval.
- **Compared with.** A build cache in the release, refused: any job on `main` can write one. Equal
  commits, refused: the merge commit is new every time. Thin link-time optimisation in place
  of fat, left for its own decision because it changes the shipped program: on an M-series Mac with
  four compile jobs the app took 504 s in place of 681 and grew from 52.1 to 55.2 MB, the MCP program
  59 s in place of 129 and from 18.9 to 20.1 MB (2026-12-19, one run each; speed not measured).
- **Can miss.** A build step that downloads something unpinned can differ between two builds of one
  tree, as it could between two releases. One more merge after the preparation wastes it.
- **Source.** [SLSA build provenance](https://slsa.dev/spec/v1.0/provenance),
  [GitHub artifact attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations).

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

### A token or a message without a reader is refused

- **Problem.** `knip` follows imports, and a design token or a message is read by its name, often one
  put together while the app runs. 23 tokens and 87 messages had outlived their screens unseen.
- **What we do.** `unread-token` and `unread-message-keys` list what is declared and look for a reader
  in the code: the name itself, a Tailwind utility, or a composed name whose gaps hold words the code
  says. Copy a draft spec wrote ahead of its screen is listed under that spec.
- **Measured.** 0.2 and 2.4 s. A planted token and a planted message each turn their check red, and a
  name left only in a comment or a test does not count as a reader (2026-12-19).
- **Compared with.** Reading plain text for the last part of a key, refused: every key passed, since
  `title` stands somewhere. A type-checked key union, refused: it cannot follow composed keys.
- **Can miss.** A dead key whose words still stand in a composed name, such as a state no code sets.

### Rust code no shipped code names, and fixtures no test opens, are refused

- **Problem.** The Rust compiler reports an unused private item, but takes every `pub` item of a
  library for used, because another crate might call it. Cargo builds a listed dependency whether or
  not the crate names it. A fixture outlives the test that opened it. On 2026-12-19 that was a whole
  module, some eighteen functions and constants, five dependency lines and five fixture files.
- **What we do.** `unread-rust-code` reads the workspace as text, without comments, test-only items
  and re-exports, and refuses a public item that only its definition names. An item kept public for
  the tests is listed with what they do with it, and an entry goes with its item. The same file
  refuses a dependency its crate never names; `unread-fixtures` does it for `tests/fixtures/`.
- **How the first sweep went further.** On a copy of the workspace every public function and constant
  no other crate names was narrowed to `pub(crate)`, and `cargo check` then listed what is dead. It
  took a minute and follows real calls. Repeat it for a large cleanup; it is too slow for each change.
- **Measured.** 0.1 s for the Rust check and 0.7 s for the fixtures. A planted function, dependency
  and fixture each turn their check red (2026-12-19).
- **Compared with.** [cargo-machete](https://github.com/bnjbvr/cargo-machete) (MIT) finds unused
  dependencies the same way, by text, so it would add an install and no reach.
  [cargo-udeps](https://github.com/est31/cargo-udeps) (MIT OR Apache-2.0) asks the compiler but needs
  a nightly toolchain and a build of its own.
- **Can miss.** An item whose name some other item shares, such as `new`, and code only dead code
  calls. The narrowed copy finds both.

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
| One Cargo target folder for all worktrees | Branches can use each other's build output |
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
