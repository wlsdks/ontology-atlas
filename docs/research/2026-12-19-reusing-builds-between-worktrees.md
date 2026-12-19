---
title: Reusing build and test work between worktrees on one Mac
doc_type: research
status: current
area: process
date: 2026-12-19
---

# Reusing build and test work between worktrees on one Mac

**Question.** How do large teams reuse build and test work on one machine, and
what would save the most on a Mac with many worktrees?

**Answer.** Copy only the compiled third-party crates into a new worktree, never
the whole Cargo folder: we copied the whole folder in a small test and Cargo ran
the other worktree's code without noticing. Third-party crates alone took 2.1
seconds and about 4 MB of new disk for 3.1 GB of files. One open tool seeds new
worktrees this way (S1), a second restores outputs across worktrees (S2). Our kept
passes already live in the shared Git folder; Turborepo and Nx also share their
caches between worktrees (S3, S4).

"Ours" marks what we measured on this Mac on 2026-12-19, with other work running.

## Why not one shared folder, or a full copy

Cargo decides by modification times. A worktree edited before the donor was built
looks up to date, and Cargo reports nothing to build (ours, Cargo 1.100.0). The
same kind of fault is reported by Cargo's users, for a shared build folder too
(S5, S6).

## Ranked

1. **Copy third-party units only.** Cargo 1.100 has a new layout for what it
   builds on the way (S7); in ours each package has its own folder, which makes
   this simple. Never copy workspace crates, copy only while no build holds the
   donor (S1), keep modification times (our own finding), and skip a unit whose
   files name the donor (S8). Our `tauri`
   unit is one: its output holds absolute paths, and a moved folder fails until a
   later version of Tauri (S9). *Expected, not measured:* 92 seconds down to
   between 25 and 45.
2. **Try one of the two tools in one worktree** (S1 is MIT, S2 is Apache-2.0).
   Both do more than step 1. Both also have closed bugs of our kind: a Tauri macro
   that failed (S10), and a stale result served in another worktree, which its
   reporter puts down to embedded files missing from the key (S11).
3. **Give target folders a budget.** It saves disk, not time. Ours holds 70 GB, of
   which about 44 GB is our own crates and 13 GB incremental state. Bazel trims its
   disk cache by size or age while idle (S12).
4. **Check macOS's scan of new programs.** A trivial test that takes over 0.2
   seconds is the sign (S13). Changing the setting is the owner's decision.

Smaller ideas not yet timed: seeding TypeScript's build info, one shared folder
for Node's compile cache, and pnpm's shared store, which is experimental (S14).

## What to leave alone

- **Copying incremental state.** One tool shipped it and took it out again: links
  failed and real work was not faster (S15).
- **sccache.** By default it caches neither procedural macros nor programs, and
  skips incremental crates (S16).
- **Vitest's module cache, for now.** It can replay stale code (S17) and cannot be
  shared between checkouts (S18).

## How others keep a reused result honest

- Microsoft's BuildXL keys on the files a step was seen to read (S19). Nx compares
  what a task read with what it declared (S4). A traced run now and then would
  show what our kept passes do not name.
- Next.js has an experimental setting that fills a new worktree's cache once from
  the newest one (S20). Cursor prepares an environment every hour, and one that
  failed to build never becomes the active one (S21).
- Turborepo restores files unchanged, absolute paths included (S3).

## What stays unproven

The saving of step 1: `cargo build --timings` on one cold build, adding up the
third-party units, settles it and comes first. We installed and ran none of the
tools. Figures other projects publish are their own and were measured on other
machines.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [mr-boxington, managed targets](https://github.com/jdx/mr-boxington/blob/main/docs/managed-targets.md) | jdx, undated | 2026-12-19, part | MIT | Which units may be seeded | ours | rule |
| S2 | [kache](https://github.com/kunobi-ninja/kache) | kunobi-ninja, undated | 2026-12-19, part | Apache-2.0 | A second tool that restores outputs across worktrees | ours | asserted |
| S3 | [Turborepo caching](https://turborepo.dev/docs/crafting-your-repository/caching) | Vercel, undated | 2026-12-19, part | no licence seen; facts only | Worktrees share a cache; files come back unchanged | ours | rule |
| S4 | [Nx 22.7](https://nx.dev/blog/nx-22-7-release) | Nx, 2026-04 | 2026-12-19, part | no licence seen; ideas only | Reads compared with declared inputs; a cache across worktrees | ours | asserted |
| S5 | [Cargo issue 16642](https://github.com/rust-lang/cargo/issues/16642) | Cargo contributors, 2026-02-14 | 2026-12-19, part | GitHub terms; facts only | A stale result taken as fresh, open | ours | asserted |
| S6 | [Cargo issue 17312](https://github.com/rust-lang/cargo/issues/17312) | Cargo contributors, 2026-08-05 | 2026-12-19, part | GitHub terms; facts only | The same with a shared build folder | ours | asserted |
| S7 | [Cargo changelog](https://doc.rust-lang.org/nightly/cargo/CHANGELOG.html) | Cargo team, 2026-11-12 | 2026-12-19, part | MIT or Apache-2.0 | A new layout for intermediate output | ours | rule |
| S8 | [mr-boxington change 641](https://github.com/jdx/mr-boxington/pull/641) | jdx, 2026-10-03 | 2026-12-19, part | MIT | Units that name the donor are skipped | ours | asserted |
| S9 | [Tauri change 16199](https://github.com/tauri-apps/tauri/pull/16199) | Tauri contributors, 2026-10-03 | 2026-12-19, part | MIT or Apache-2.0 | Permission files break when the folder moves | ours | asserted |
| S10 | [mr-boxington issue 1000](https://github.com/jdx/mr-boxington/issues/1000) | mr-boxington users, 2026-11-22 | 2026-12-19, part | GitHub terms; facts only | A Tauri macro failed | ours | asserted |
| S11 | [kache issue 760](https://github.com/kunobi-ninja/kache/issues/760) | kache users, 2026-08-15 | 2026-12-19, part | GitHub terms; facts only | A stale result in a second worktree; the cause is the reporter's | ours | asserted |
| S12 | [Bazel remote caching](https://bazel.build/remote/caching) | Bazel, undated | 2026-12-19, part | no licence seen; facts only | Trimming by size or age while idle | ours | rule |
| S13 | [nextest on macOS](https://nexte.st/docs/installation/macos/) | nextest, undated | 2026-12-19, part | no licence seen; facts only | The sign of a scanned program | ours | asserted |
| S14 | [pnpm global virtual store](https://pnpm.io/global-virtual-store) | pnpm, undated | 2026-12-19, part | no licence seen; facts only | Experimental | ours | rule |
| S15 | [mr-boxington change 943](https://github.com/jdx/mr-boxington/pull/943) | jdx and contributors, 2026-11-13 | 2026-12-19, part | MIT | Incremental state is no longer copied | ours | measured |
| S16 | [sccache and Rust](https://github.com/mozilla/sccache/blob/main/docs/Rust.md) | Mozilla, undated | 2026-12-19, part | Apache-2.0 | What it leaves out by default | ours | rule |
| S17 | [Vitest issue 11575](https://github.com/vitest-dev/vitest/issues/11575) | Vitest users, 2026-10-14 | 2026-12-19, part | GitHub terms; facts only | Stale code can be replayed | ours | asserted |
| S18 | [Vitest issue 11244](https://github.com/vitest-dev/vitest/issues/11244) | Vitest users, 2026-09-11 | 2026-12-19, part | GitHub terms; facts only | No sharing between checkouts | ours | asserted |
| S19 | [BuildXL cache lookup](https://github.com/microsoft/BuildXL/blob/main/Documentation/Wiki/Advanced-Features/Two-Phase-Cache-Lookup.md) | Microsoft, undated | 2026-12-19, part | MIT | Keys from observed reads | ours | rule |
| S20 | [Next.js worktree seed](https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopackSeedCacheFromWorktree) | Vercel, 2026-12-07 | 2026-12-19, part | no licence seen; ideas only | A new worktree's cache is filled once | ours | rule |
| S21 | [Cursor builds](https://cursor.com/blog/builds) | Cursor, 2026-08-13 | 2026-12-19, part | no licence seen; ideas only | Prepared environments; a failed one is not used | ours | asserted |
