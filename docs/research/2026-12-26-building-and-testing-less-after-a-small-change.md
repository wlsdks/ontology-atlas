---
title: Building and testing less after a small change
doc_type: research
status: current
area: process
date: 2026-12-26
---

# Building and testing less after a small change

**Question.** How have companies with large code, well-known Rust projects and the Rust
project cut the cost of building and testing after a small change, and which way could take
away nine tenths of ours?

**Answer.** No source shows nine tenths on average. The nearest case to ours estimated, in a
replay, 99 % less test time on one small change and 15 % over thirty (S5). Choosing tests by the code they ran (A) has the
evidence and must carry most of the gain; one build folder for all worktrees (B) has the
evidence against it, while the fixed selection inside B is well supported (S23, S24, S28).

"Ours" marks our own arithmetic or inference. "Claim" marks a maker's figure about its own
product. Copying outside libraries into a new worktree, choice by crate and the public-face
hash are held in the files of 2026-12-19, 2026-12-24 and 2026-12-25 here.

## What nine tenths would ask of us (ours)

First sight of our cost, three changes: 73 % of the processor time runs tests, 20 % builds test
programs, 6 % is clippy.

| If building and clippy cost | Test time that must go |
|---|---|
| nothing at all | 88 % |
| a fifth of today's building, half of today's clippy | 97 % |

So the building side alone can never give more than about a quarter, and choosing tests alone
never more than 73 %. Both are needed, and the tests decide it.

## Ranked

| | What, and who | Gain, date, conditions | What it cost or broke | State | Fit |
|---|---|---|---|---|---|
| 1 | Tests chosen by the code each one ran: Mentimeter (S5) | Replay of 30 changes, Dec 2026, 5,894 Rust tests, many starting Git: an estimated 15 % less test time in all; 99 % on one small change | Recording is 1.76 times slower; 3 of 30 replays left out a failing test, which they say the change could not reach | in use there on one fixed compiler | Best |
| 2 | The same by compiled code: cargo-dissect (S1) | No time published | Dated 24 December 2026, and we found no user reports; its own instrumented build folder | stable, new | Best form of A, unproven |
| 3 | Hash over everything a test can reach: TASTING, C (S3) | 2022, 48-core server: test runs avoided 95, 66, 10 %; whole time −24, −50, +2 % | Function pointers and whole-program tests spoil it | research | Warning for A |
| 4 | One feature set for every selection: Oxide with cargo-hakari (S28) | Late Sept 2024, Linux, 14 usual builds in a row: 717 to 418 s | First build can be longer; hides a missing feature | a tool of its own | High |
| 5 | A compiler store, each worktree its own folder: DocSpring with kache (S24) | Nov 2026, M2 Pro: next worktree 99 to 14 s | Stale results were reported and closed (S26) | a young tool | High |
| 6 | One shared build folder: DocSpring before that (S24) | 99 to 22 s | Ran another branch's code; all waited on one lock | stable setting, not endorsed (S23) | Avoid |
| 7 | Few test programs, not one: uv (S34) | June 2026, 2,958 tests: 62, 12, 1 programs; one test edited 2.6, 2.6, 7.5 s | CI time did not change | stable | Medium |
| 8 | Bazel for Rust: OpenAI Codex (S14) | Jan 2026, Linux, one job each: 9m20s to 1m37s with a remote store | Two build systems; advisory for a time when the store's key was revoked | experimental there | Low |
| 9 | A new Rust compiler: Blaze (S41) | Claim, Oct 2026, Linux: 19 to 83 times faster rebuild | Misses lints; a failed test once counted as passed | experimental | Watch |
| 10 | Dynamic linking (Bevy), hot patching (Subsecond) (S32, S31) | Bevy: no figure; Subsecond under 0.5 s (claim) | Not for shipping; only the crate with `main.rs` | stable; experimental | Low |

## 1. Choosing tests by what they reach

**What large companies report.** Meta learned from past runs, halved the cost, and still
reported over 95 % of single failures and 99.9 % of faulty changes (S6). Google says that very
few tests ever fail and that those lie close to the changed code (S7). Microsoft's product runs
the affected, the new and the previously failing tests, falls back to all for a file kind it
does not know, and advises a full run at set intervals (S8).

**In Java** two known tools, Ekstazi and STARTS, are in use; a 2023 study made them
select 42 and 32 % fewer tests and called the older techniques stuck (S9).

**In Rust.** A study on 13 projects brought the whole time down to 68 % by crate, 63 % by
reading the code, and 53 % by recording a run. On planted faults these kept 99.99, 97.87 and
99.97 % of the failing tests (S4). Its tool needs a compiler from December 2023, and its authors
recommend the crate level to most people (S4).

**Reading against recording: this decides how to build A.** TASTING is our idea A in C. In
OpenSSL about 40 % of all functions flowed into an average test's hash, while the test called
about 9 % (S3). Rust trait objects are tables of function pointers, the case that hurt it (ours).
Recording also has gaps: files, settings, services, and child programs started with an empty
environment (S1, S2, S5). cargo-dissect joins both. It records the functions that ran, then
follows references for what a recording cannot show, such as constants and derived code (S1).

**What a recording costs.** At Mentimeter the median source file was reached by 228 of 5,894
tests, about 4 % (share ours), and the largest by 3,446. Nine tests failed only while recording.
Under a rule that drops the record once a file is added it fitted one change in thirty; the rule
in use, seven days, fits all of them (S5).

**Other Rust tools.** cargo-affected uses text differences, calls itself extremely early and
gives no figures (S2). cargo-difftests says its documentation is unfinished (S12). nextest has
no store of results: a try inside it was closed and moved to a separate program (S11). Cargo
knows no single tests (S10). Choice by crate saves little when a large crate changes: one team's
app edit still ran 1,419 of 2,429 tests (S13).

## 2. Stored results and sealed builds

Bazel repeats a passed test only when the test or something it declares changed; the price is
that tests declare everything they read (S19). Codex reached its figure with a store on a
server, dropped a try with Buck2, and keeps Cargo as the source of truth (S14). DFINITY moved about 600,000
lines in several months, gave no times, and kept the Cargo files because Bazel had
no `cargo check` and no working editor help (S16). NVIDIA's
OpenShell tried it for weeks and declined because of missing tools and upkeep (S15). Incremental
compiling of Rust under Bazel is two open proposals (S17), so an edit in our largest crate would
compile it whole (ours). Meta says Buck2 is twice as fast as Buck1 (claim) and does not compare
it with Cargo (S18).

## 3. The same crate compiled again

| Means | State in stable 1.101 | What to know |
|---|---|---|
| `build.build-dir` | stable since 1.91 (S21) | Moves the folder; does not make sharing safe (S23) |
| New layout of that folder | stable since 1.100 (S21) | Groundwork for Cargo's own store |
| `resolver.feature-unification` | nightly only (S20, S22) | One team uses it for over 100 crates without trouble; a mode like hakari was proposed on 5 December (S29) |
| Content instead of file times | nightly only (S20) | Not for build scripts; can slow builds (S44) |
| Finer locks | nightly only (S20) | Only commands like `check` run side by side (S44) |
| Shared object storage | nightly only (S20) | Saves disk between projects |
| `profile.trim-paths` | stable since 1.101, 2026-12-24 (S21) | Takes absolute paths out of results |
| `-Zremap-cwd-prefix` | nightly only (S45) | Lets another folder reuse incremental state |
| Cargo's own store across projects | not available | 2026 goal; simple crates first, nightly first (S42) |
| cargo-hakari | a tool of its own | Its pages name no compiler it needs (S28) |

**Shared folder.** Cargo takes the same crate in two checkouts for one, compares file times,
builds nothing and runs the other's code. The report has been open since 2023 and was repeated
on macOS with 1.99.1. A Cargo maintainer wrote in August 2026 that the team does not endorse the
workflow, and named collisions, waiting and poisoned stores (S23). Taking turns removes the
race, not this fault (ours). We met the same fault in our own test of 2026-12-19.

**sccache.** By default it skips incremental crates and programs and wants equal paths. Its main
branch can now store incremental crates and ignore the worktree's folder; we did not check which
release holds these. Its own page warns that the next rebuild
may be slower and that a hit can carry the other checkout's path (S27). One team saw a hit rate
of about 60 % across folders, moved to kache, and went from 84 to 40 s in a second worktree (S40).

**mbx and kache** keep a folder for each worktree and share results by content. mbx also
restores test programs and proc macros. In a new worktree the first edit of a crate compiles it
from nothing, unless a setting is turned on that sets `RUSTC_BOOTSTRAP=1` on stable Rust (S25). kache served stale results when a macro read a
file or the project folder's path was built in; both are closed (S26).

## 4. Fewer rebuilds after a private change

The compiler's public-face hash is one large open change that is to be split, and Cargo's side is
missing (S30). Subsecond patches only the crate with `main.rs` and does not mention tests (S31).
Bevy calls dynamic linking its most effective step and warns against shipping it (S32).

## 5. Fewer test programs

Cargo joined its own test programs by 2021: building became three times faster and files five
times smaller (S33). uv did the same in 2024, went back in 2026 to twelve groups, and measured
all three shapes from one commit (S34):

| Programs | One test edited | Shared helper edited | Package built again |
|---|---|---|---|
| 1 | 7.52 s | 10.20 s | 35.18 s |
| 12 | 2.60 s | 7.60 s | 33.30 s |
| 62 | 2.58 s | 17.51 s | 42.95 s |

nextest archives let one build run on other machines (S35); on one Mac they save nothing (ours).

## 6. How large Rust projects keep local work short

- **rustc:** its test runner skips a passed test until an input is newer, but the compiler itself
  counts as an input of every test. The guide suggests worktrees, and keeps the editor's
  build folder apart, because sharing makes builds wait and delete each other's files (S37).
- **rust-analyzer:** long tests are skipped locally unless asked for (S38).
- **Zed:** let macOS skip its check of new programs, by a permission for the terminal (S39).
  nextest names the sign: a trivial test that takes over 0.2 s (S43).
- **Codex:** four server tests at once instead of one: 369.5 to 111.0 s, 16 processors (S36). That
  saves waiting, not processor time (ours).
- **Comper**, 176,496 lines: own crates go straight to the compiler with incremental state,
  outside crates through the store (S40).
- **uv and Bevy:** sections 5 and 4. For ruff we found nothing beyond the use of nextest.

## What we would try, in order

1. **One fixed selection.** Build with one feature set, by cargo-hakari, and choose with nextest
   what runs. It is stable and measured (S28). It comes first because a record of what tests ran
   holds for one set of build options (S1). *Watch:* a build of one crate alone, now and then, to
   see missing features. *Stop if* a changed `-p` still builds more than a few outside crates.
2. **A, by recording, in the shadow.** For two weeks run everything, store what A would have
   skipped, and count failures it would have missed. Try cargo-dissect first, on a copy: MIT or
   Apache-2.0, stable Rust (S1). Tests that start programs or read files by a built path always
   run. *Stop if* a real failure would have been missed that no rule can name, or if recording
   and the second build eat over a third of the gain.
3. **A store with a folder for each worktree, in place of B.** Trial mbx or kache in two
   worktrees with a planted fault in one (S24, S25, S26). The new sccache switches are the smaller
   step, but new (S27).

Then join the 181 test programs into a few groups for each crate where one shared helper reaches
many (S34).

**A:** supported if it goes by recorded runs, with a full run behind it. Warned against as a pure
hash over everything reachable. **B:** warned against as a shared folder, also in turns;
supported as a fixed selection.

## What nobody has shown

- Nine tenths less on average, on any Rust project, with builds counted.
- A on a workspace of our size, or its misses on real faults in Rust. The figures come from
  planted faults (S4), a replay (S5) or a demo of 294 tests (S1).
- A store and a choice of tests together, with several agents on one Mac.
- A shared folder that takes turns safely. Syncing each worktree into one fixed checkout before
  building would avoid the fault above in theory (ours); we found nobody who did it.
- What the checks by macOS cost us. It is quick to look at, and could be part of the 73 % (ours).

A replay of our last 100 changes with the recorded map settles the second point and tells how far
from nine tenths A stays.

## Limits of this study

Many pages were read through a summary. Three papers did not open as PDF files; S3 was then read
as a web page, the other two are not used. Figures from S1, S18, S25, S31 and S41 are the makers'
own. No source here states a patent on its method; TASTING cites one of 1982 on hash trees as
background (S3). We did not search patents.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [cargo-dissect](https://github.com/literal-software/dissect), [how it works](https://github.com/literal-software/dissect/blob/main/docs/how-it-works.md) | literal-software, 2026-12-24 | 2026-12-26, part, api | MIT or Apache-2.0 | Choice by compiled functions; limits | ours | asserted |
| S2 | [cargo-affected 0.3.0](https://docs.rs/crate/cargo-affected/0.3.0) | max-sixty, 2026-06-15 | 2026-12-26, part | MIT or Apache-2.0 | Early state, misses | ours | asserted |
| S3 | [TASTING](https://scitepress.org/PublishedPapers/2022/111392/pdf/index.html) | Paper at ICSOFT, 2022 | 2026-12-26, part | All rights reserved; facts only | A hash over all that is reachable, in C | ours | measured |
| S4 | [RustyRTS paper page](https://conf.researchr.org/details/icst-2025/icst-2025-papers/30/RustyRTS-Regression-Test-Selection-for-Rust), [tool](https://github.com/tum-i4/rustyrts) | Hundsdorfer, Würsching, Pretschner, 2025-04-02 | 2026-12-26, part | Tool Apache-2.0; page: no licence seen, facts only | Three ways in Rust | ours | measured |
| S5 | [Tests from per-test coverage](https://github.com/mentimeter/adlc-next/pull/2494) | Mentimeter, 2026-12-22 | 2026-12-26, part, api | MIT | Replay of 30 changes, cost, gaps | ours | measured |
| S6 | [Predictive Test Selection](https://arxiv.org/abs/1810.05286) | Machalica and three others at Facebook, 2018-10-11 | 2026-12-26, part | CC BY-NC-SA 4.0; facts only | Half the cost, few misses | ours | measured |
| S7 | [Taming Google-Scale Continuous Testing](https://research.google/pubs/taming-google-scale-continuous-testing/) | Memon and six others, 2017 | 2026-12-26, part | No licence seen; facts only | Few tests ever fail | ours | measured |
| S8 | [Test Impact Analysis](https://learn.microsoft.com/en-us/azure/devops/pipelines/test/test-impact-analysis?view=azure-devops) | Microsoft, 2026-05-07 | 2026-12-26, full | No licence seen; facts only | What runs, the fallback | ours | rule |
| S9 | [More precise test selection](https://par.nsf.gov/biblio/10421200) | Liu and four others, 2023-07-01 | 2026-12-26, part | No licence seen; facts only | Ekstazi and STARTS improved | ours | measured |
| S10 | [Rerun tests of changed crates](https://internals.rust-lang.org/t/cargo-idea-cli-option-to-only-rerun-tests-in-crates-with-changes/22108) | Rust forum, 2025-01-03 | 2026-12-26, part | No licence seen; facts only | Cargo knows no single tests | ours | asserted |
| S11 | [nextest 3443](https://github.com/nextest-rs/nextest/pull/3443), [3551](https://github.com/nextest-rs/nextest/pull/3551) | camelid, 2026-07-03 | 2026-12-26, part, api | Apache-2.0 | A result store tried and moved out | ours | asserted |
| S12 | [cargo-difftests](https://dnbln.dev/cargo-difftests/) | dnbln, 2025-09-12 | 2026-12-26, part | All rights reserved; facts only | State only | ours | asserted |
| S13 | [Affected tests in a firmware project](https://github.com/patrikduksin/cycling/pull/582) | patrikduksin, 2026-11-30 | 2026-12-26, full, api | MIT | What choice by crate leaves | ours | measured |
| S14 | [Codex with Bazel 8875](https://github.com/openai/codex/pull/8875), [advisory 58717](https://github.com/openai/codex/pull/58717), [its document](https://github.com/openai/codex/blob/main/codex-rs/docs/bazel.md) | Codex, 2026-11-01 | 2026-12-26, full, api | Apache-2.0 | One pair of times, upkeep | ours | measured |
| S15 | [OpenShell on Bazel](https://github.com/NVIDIA/OpenShell/pull/2543) | NVIDIA OpenShell, 2026-08-20 | 2026-12-26, part, api | Apache-2.0 | Why it was declined | ours | asserted |
| S16 | [Scaling Rust builds with Bazel](https://mmapped.blog/posts/17-scaling-rust-builds-with-bazel) | Roman Kashitsyn, 2023-03-20 | 2026-12-26, part | CC BY 4.0 | Size, length, losses | ours | asserted |
| S17 | [rules_rust 3925](https://github.com/bazelbuild/rules_rust/pull/3925), [4184](https://github.com/bazelbuild/rules_rust/pull/4184) | rules_rust contributors, 2026-07-31 | 2026-12-26, part, api | Apache-2.0 | Incremental builds not merged | ours | asserted |
| S18 | [Buck2 introduced](https://engineering.fb.com/2023/04/06/open-source/buck2-open-source-large-scale-build-system/) | Meta, 2023-04-06 | 2026-12-26, part | No licence seen; facts only | Twice Buck1 | ours | asserted |
| S19 | [Bazel manual](https://bazel.build/docs/user-manual), [test encyclopedia](https://bazel.build/reference/test-encyclopedia) | Bazel, undated | 2026-12-26, part | No licence seen; facts only | When a test repeats | ours | rule |
| S20 | [Cargo, unstable features](https://doc.rust-lang.org/nightly/cargo/reference/unstable.html) | Cargo team, undated | 2026-12-26, part | MIT or Apache-2.0 | What is nightly only | ours | rule |
| S21 | [Cargo changelog](https://doc.rust-lang.org/nightly/cargo/CHANGELOG.html) | Cargo team, 2026-12-24 | 2026-12-26, part | MIT or Apache-2.0 | Versions and dates | ours | rule |
| S22 | [Cargo, build performance](https://doc.rust-lang.org/cargo/guide/build-performance.html) | Cargo team, undated | 2026-12-26, part | MIT or Apache-2.0 | Features change with the selection | ours | rule |
| S23 | [Cargo issue 12516](https://github.com/rust-lang/cargo/issues/12516), [17312](https://github.com/rust-lang/cargo/issues/17312) | Cargo contributors, 2026-08-05 | 2026-12-26, part, api | GitHub terms; facts only | Wrong results from a shared folder | ours | measured |
| S24 | [Worktrees with kache](https://docspring.com/blog/posts/rust-git-worktrees-kache/) | Nathan Broadbent at DocSpring, 2026-11-14 | 2026-12-26, part | No licence seen; facts only | Three set-ups on one Mac | ours | measured |
| S25 | [mbx](https://github.com/jdx/mr-boxington), [incremental](https://github.com/jdx/mr-boxington/blob/main/docs/incremental.md), [limits](https://github.com/jdx/mr-boxington/blob/main/docs/limits.md) | jdx, undated | 2026-12-26, part, api | MIT | What it shares, first edits | ours | asserted |
| S26 | [kache 760](https://github.com/kunobi-ninja/kache/issues/760), [167](https://github.com/kunobi-ninja/kache/issues/167) | kache users, 2026-08-15 | 2026-12-26, part, api | GitHub terms; facts only | Stale results, closed | ours | asserted |
| S27 | [sccache and Rust](https://github.com/mozilla/sccache/blob/main/docs/Rust.md), [Git root change](https://github.com/mozilla/sccache/commit/fc358bfb) | Mozilla, 2026-12-22 | 2026-12-26, part, api | Apache-2.0 | New switches and their warnings | ours | rule |
| S28 | [hakari on Omicron](https://github.com/guppy-rs/hakari-on-omicron-perf), [about hakari](https://docs.rs/cargo-hakari/latest/cargo_hakari/about/index.html) | hakari's maintainer at Oxide, 2024-10 | 2026-12-26, part, api | Apache-2.0 for the tool; CC0 stated for the data | Fourteen builds in a row | ours | measured |
| S29 | [Cargo issue 14774](https://github.com/rust-lang/cargo/issues/14774), [change 17860](https://github.com/rust-lang/cargo/pull/17860) | Cargo contributors, 2026-12-05 | 2026-12-26, part, api | GitHub terms; facts only | State of unification | ours | asserted |
| S30 | [Tracking issue 158844](https://github.com/rust-lang/rust/issues/158844) | Rust contributors, 2026-12-02 | 2026-12-26, part, api | GitHub terms; facts only | State of the public-face hash | ours | rule |
| S31 | [Subsecond 0.7.10](https://docs.rs/subsecond/latest/subsecond/) | Dioxus, undated | 2026-12-26, part | MIT | Limits | ours | asserted |
| S32 | [Bevy set-up](https://bevy.org/learn/quick-start/getting-started/setup/) | Bevy, undated | 2026-12-26, part | No licence seen; facts only | Dynamic linking | ours | asserted |
| S33 | [Delete Cargo integration tests](https://matklad.github.io/2021/02/27/delete-cargo-integration-tests.html) | matklad, 2021-02-27 | 2026-12-26, part | Repository Apache-2.0 | One test program | ours | measured |
| S34 | [uv 19770](https://github.com/astral-sh/uv/pull/19770), [uv 8093](https://github.com/astral-sh/uv/pull/8093) | uv, 2026-06-10 | 2026-12-26, part, api | Apache-2.0 | One, twelve, sixty-two | ours | measured |
| S35 | [nextest archives](https://nexte.st/docs/ci-features/archiving/) | nextest, undated | 2026-12-26, part | CC BY 4.0 | Build once, run elsewhere | ours | rule |
| S36 | [Codex 26479](https://github.com/openai/codex/pull/26479) | Codex, 2026-06-09 | 2026-12-26, full, api | Apache-2.0 | More tests at once | ours | measured |
| S37 | [rustc guide, workflows](https://rustc-dev-guide.rust-lang.org/building/suggested.html), [running tests](https://rustc-dev-guide.rust-lang.org/tests/running.html), [its test runner](https://github.com/rust-lang/rust/blob/main/src/tools/compiletest/src/discovery.rs) | Rust project, undated | 2026-12-26, part | MIT or Apache-2.0 | Skipped passes, separate builds | ours | rule |
| S38 | [rust-analyzer, contributing](https://github.com/rust-lang/rust-analyzer/blob/master/docs/book/src/contributing/README.md) | rust-analyzer, undated | 2026-12-26, part, api | MIT or Apache-2.0 | Long tests off by default | ours | rule |
| S39 | [Zed on macOS](https://zed.dev/docs/development/macos) | Zed, undated | 2026-12-26, part | No licence seen; facts only | Checks of new programs | ours | rule |
| S40 | [Comper's Rust CI](https://blog.waleson.com/2026/08/how-we-brought-our-rust-ci-from-20.html) | Jouke Waleson, 2026-08-17 | 2026-12-26, part | No licence seen; facts only | sccache against kache | ours | measured |
| S41 | [Blaze](https://github.com/indexable-inc/blaze), [install guide](https://github.com/indexable-inc/blaze/blob/main/packages/site-web/guides/install.md), [issue 3347](https://github.com/indexable-inc/blaze/issues/3347) | Indexable, 2026-12-08 | 2026-12-26, part, api | MIT or Apache-2.0 | Claims and gaps | ours | asserted |
| S42 | [Goal: Cargo cache across workspaces](https://goals.rust-lang.org/2026/cargo-cross-workspace-cache.html) | Rust project, 2026 | 2026-12-26, part | No licence seen; facts only | Scope of the goal | ours | rule |
| S43 | [nextest on macOS](https://nexte.st/docs/installation/macos/) | nextest, undated | 2026-12-26, part | CC BY 4.0 | The sign of a checked program | ours | asserted |
| S44 | [Cargo issue 14136](https://github.com/rust-lang/cargo/issues/14136), [4282](https://github.com/rust-lang/cargo/issues/4282) | Cargo contributors, 2026-09-03 | 2026-12-26, part, api | GitHub terms; facts only | Limits of two nightly features | ours | rule |
| S45 | [remap-cwd-prefix](https://doc.rust-lang.org/nightly/unstable-book/compiler-flags/remap-cwd-prefix.html) | Rust project, undated | 2026-12-26, part | MIT or Apache-2.0 | What it does; nightly | ours | rule |
