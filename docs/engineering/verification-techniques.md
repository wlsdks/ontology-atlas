---
title: Verification techniques, and why each was chosen
doc_type: runbook
status: current
area: process
---

# Verification techniques, and why each was chosen

Read this before you add, replace or drop a way of checking a change. It keeps the rules for adding
one, the techniques that wait, those we refused, and the licences of the tools. What is in use has
one file each, with its figures and its limits. The order of the work and its targets are in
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

Each technique in use has its own file in [`docs/improvements/checks/`](../improvements/README.md):
the problem it answers here, what it saved, what it was compared with, what it can miss and where
the idea comes from. Those that shorten a release stand in `release/` beside it.
[The list](../improvements/INDEX.md) gives one line for each. Add a new one there, with its licence
in the table below.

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
