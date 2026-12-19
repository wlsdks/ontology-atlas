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

### The Mac's graphics chip draws for browser tests

- **Problem.** Headless Chromium drew WebGL on the processor, which every map spec pays for.
- **What we do.** `--use-angle=metal` on a Mac outside CI (`playwright.config.ts`).
- **Measured.** Six map specs, two runs each way in turn: processor time 326 and 326 s, then 228 and
  213 s; elapsed 248 and 253 s, then 243 and 233 s; all 18 tests passed each time.
- **Can miss.** A picture that differs between a Mac and CI. The release run is CI's.

### Map motion is played on a simulated clock, without a browser

- **Problem.** Map specs are 43 % of browser time, and most of that is waiting for motion to finish.
- **What we do.** `src/widgets/ontology-map/ui/flat-motion/` mounts the real map with the real Rust
  layout, steps a clock by hand and reads every frame's drawing calls. Each browser spec keeps one
  journey with a real mouse.
- **Measured.** Four specs, browser time 220 s, then 45 s, with 8 to 20 s of simulation in its place.
  Eleven planted faults: the simulation caught all eleven, the old specs ten (2026-12-19).
- **Compared with.** Faster real-time specs; picture comparison, refused because results differ by
  machine.
- **Can miss.** Real fonts, dropped frames and the browser's own drawing, and a panel whose recorded
  place has gone stale; the journeys and the release run cover those.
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

### A heavy step takes a share of the cores

- **Problem.** Every runner starts a process per core, so two heavy steps at once filled the Mac twice
  and its fans ran. One crate's tests alone used 11 of 18 cores.
- **What we do.** `scripts/lib/heavy-slots.mjs` runs two heavy steps at most, gives each half the cores
  and a lower priority than the person's own programs.
- **Compared with.** One step at a time, refused: two at once finish 8 to 14 % more a minute.
- **Can miss.** A test that fails only under a full machine; CI runs without the limit.

## Next

| Technique | Why it waits | Idea from |
|---|---|---|
| Heavy tests every night on GitHub's machines, a red one blocking the release | Needs the list of tests that protect data, which stay on changes to their code | [SQLite](https://sqlite.org/testing.html), [Rust](https://rustc-dev-guide.rust-lang.org/tests/ci.html), [Kubernetes](https://github.com/kubernetes/community/blob/master/contributors/devel/sig-testing/e2e-tests.md) |
| Map states as files, opened one after another on one page | Needs the reset rules between two states | [MapLibre](https://github.com/maplibre/maplibre-gl-js/blob/main/test/integration/render/render.test.ts) |
| A short line for a passed step, and only the cause for a failed one | 590 KB a run is printed now, which an agent reads to find one line | [Spotify](https://engineering.atspotify.com/2025/12/feedback-loops-background-coding-agents-part-3) |
| A change that weakens its own check is read by a reviewer | Needs the list of files that hold the checks | [Anthropic](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/) |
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
