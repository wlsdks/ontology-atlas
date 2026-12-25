---
title: What shape serves a very large Rust workspace that changes all day
doc_type: research
status: current
area: architecture
date: 2026-12-25
---

# What shape serves a very large Rust workspace that changes all day

**Question.** Which structure is known, with evidence, to serve a very large Rust
workspace best when many small features come and go every day, and where does the known
practice stop?

**Answer.** Known practice is a flat folder of crates in a wide graph: a few steady crates
at the bottom, features side by side, one thin program on top (S1, S2, S3). Cutting the app
crate fits that for edits near the top. It does not help an edit low down, and the crates
we plan stand almost in one line, which is the shape that gains least. The general cure, to
skip dependents when a crate's public face is unchanged, is not in any Rust release (S4, S5).

"Ours" marks our own arithmetic or inference. What earlier files here already hold (the
thousand crates of Feldera, the build times of Codex, Zed's split tests) stands in
`2026-12-24-which-checks-are-worth-running.md` and is not repeated.

## What this says about our plan

This is about the plan as it stood in the morning of 2026-12-25: eleven crates, nearly in one line. It was changed the same day
because of this file; `docs/architecture/layers.md` 4.4 holds the crates side by side and a replay of them.

**1. The planned crates form a chain (ours).** In the table of `layers.md` 4.4 the longest
path runs through ten of the eleven crates. Adding up its lines, a change to one of them
compiles this share of the eleven again when the whole app is built:

| Changed crate | Lines compiled again | Share |
|---|---|---|
| model calls | 259,807 | 100 % |
| Git review | 213,237 | 82 % |
| library | 129,306 | 50 % |
| agent hosting | 106,987 | 41 % |
| work screen | 79,953 | 31 % |
| harness | 42,286 | 16 % |

The one second we measured holds for a crate's own tests, not for the app above it. An
author of rust-analyzer explains why a chain is slow and a wide graph is not (S2). So the
edges between areas matter more than the number of crates.

**2. Cutting has helped the top and not the bottom, wherever someone timed it.**

- A game of about 20,000 lines: a text edit in an upper crate went from 12.3 to 7.1 s in the
  second round of cutting, a number edit in the core crate from 8.9 to 10.1 s in the first. The
  work took over a week (S6).
- Materialize gives a unit up to three crates: types, interface, implementation. One such
  cut took a compile check from 45 to 23 s but left the test program at 1m40s, because
  linking ruled. Another took a test round from 2m12s to 53 s (S3).
- The Rust compiler's guide says its central crate is still very large, that moving code
  out had mixed results, and that related code is now spread over several crates (S7).

**3. Most rebuilds above a changed crate are probably needless.** One person compared about
200 recent commits in each of five projects by the public face of every changed crate:

| Project | Changes that left the public face alone |
|---|---|
| Zed | 66 % |
| Bevy | 73 % |
| rust-analyzer | 75 % |
| Deno | 78 % |
| Nushell | 95 % |

This is one author's count, made with a tool of their own. A Cargo contributor and a Zed
developer pointed out that the tool only chooses what to build and cannot stop the later
rebuild (S8). The count says what a cure would be worth; it is not a cure.

## Large projects and how they are laid out

Folders counted through GitHub's interface on 2026-12-25; they are not all crates.

| Project | Folders | What it shows |
|---|---|---|
| Zed (S9) | 241 | One flat folder. It moved setting types into a crate of their own so that changes to its interface library stop reaching them (S10) |
| Codex (S11) | 134 | One flat folder. A public trait now separates agent control from where agents run (S12) |
| Materialize (S13) | 125 | Types, interface, implementation, by name (S3) |
| uv (S14) | 92 | One flat folder |
| rustc (S15) | 80 | One flat folder; nearly everything stands on one central crate (S7) |
| Bevy (S16) | 67 | One flat folder |
| Ruff (S17) | 56 | Flat, after rust-analyzer's author; yet all lint rules stay in one crate (S18) |
| rust-analyzer (S19) | 37 | Flat; chosen crates are marked as boundaries whose interface is kept steady (S20) |

**Why flat.** Cargo's names are flat anyway, and a tree forces a decision for each new
crate and decays. The author gives this for 10,000 to a million lines, from experience and
not from a measurement (S1). Folder and crate carry the same name.

**What was undone or did not pay.**

- *Servo* tried in 2018 to split its largest crate with generic types: about 12,000 changed
  lines, two months until it compiled, and it was closed unmerged (S21, S22). A new attempt
  moved WebGPU out in 2026. Its developer reports most of the encapsulation and no gain in
  compile time, because the generic code is still produced in the old crate (S23).
- *Tokio* folded most of its crates back into one in 2019 and made the parts optional. A
  first program went from 43 crates and 50 s to 23 and 40 s, or 13 and 13 s with three
  parts chosen (S24). It is a library, so this speaks about dependencies, not daily edits.
- *Pernosco* had 48 crates, 85,000 lines and 81 test programs, 50 of them without a test,
  4.2 GB in a debug build. Its author leaned towards fewer, larger crates (S25).
- *TiKV's* engineers gave up several attempts to pull modules out of tangled code (S26).

## Stopping a low change from compiling what stands on it

| Way | State | Evidence | What it costs |
|---|---|---|---|
| Interface crate apart from the implementation; only the program names both | stable | Materialize's times above (S3) | Private things become public; edges creep back unless CI refuses them (S3) |
| `dyn` ports | stable | No published rebuild time found | One indirect call; one more place to look |
| Thin generics over a plain function | stable | Advised by rust-analyzer's author without times (S2); Servo shows the failure (S23) | Little |
| Public-face hash in the compiler | not merged | Private branch: a check from 4 to 1.8 s, 0.81 s with Cargo changed too; rust-analyzer 3 to 1.5 s (S27) | See below |
| Cargo stops when an output is unchanged | proposal, open | None yet (S28) | Today a comment changes the output (S29) |
| Functions declared in one crate, filled in another | nightly experiment (S30) | None found | Not for use yet |

**State of the public-face hash on 2026-12-25.** The goal was accepted in October as wished
for nightly, with stabilising after it, and its funding was open (S5). The large change is
open; a reviewer finished reading it on 11 December and asked for it in small parts (S31).
The tracking issue lists what is missing: Cargo's side, about 25 % extra on a rebuild where
nothing changed, and one form of symbol names that fails outright (S4).

**What would help it later.** Positions in the file count as part of the public face, so an
edit inside a public function still reaches its dependents. Private code in a file of its
own does not (S31). The goal's text warns that this may push people to write thin public
functions over private ones (S5). It is no reason to rewrite anything now.

## What the compiler offers for the edit loop on a Mac

| Means | State | Number and conditions | For us |
|---|---|---|---|
| Parallel front end | on by default in nightly since 2026-11-14, two threads; off in stable | One crate from nothing, debug: 14 % less with 2 threads, 36 % with 8. After an edit: 3 to 5 %. All of Cargo, check only: 15 % with 8 (S32) | Small for edits; no date for stable |
| Cranelift | nightly | Zed after an edit: 12 % faster with line tables, 5 % without; 16 cores, system not named (S33) | Small. An earlier goal was closed because machine code is a smaller share of real edits than expected (S34) |
| Another linker | stable | The performance book sees no need for one on a Mac (S35). Chromium measured Apple's up to 4 to 6 times faster than LLD on ARM (S36) | Keep Apple's |
| Wild | early on Mac | Links itself there, off by default (S37) | Wait |
| `line-tables-only` | stable | 2 to 30 % fewer cycles (S38) | We have it |
| `split-debuginfo` | stable | Already unpacked by default on a Mac (S39) | Nothing to gain |
| Hot patching with Subsecond | experimental | Under 0.5 s claimed; only the crate with `main.rs`, no changed structs (S40) | Does not fit: our code is in libraries. The Tauri request is open (S41) |

No published limit for the size of an incremental crate was found. The compiler team's
survey names rebuilt dependents and linking as the common complaints; 55 % of those who
answered wait over ten seconds for a rebuild (S38).

## Adding and removing features

- **One folder a feature.** We found opinions and no study of large Rust code. The nearest
  evidence is on merging: in 73,504 merges of web projects, conflicts were significantly
  likelier when both sides touched the same feature slice (S42).
- **Registries without a list.** The `inventory` crate gives merge conflicts in a central
  list as its reason to exist (S43). Such registering before `main` can fail silently: on
  macOS the entries of `divan`, a benchmark library that registers the same way, vanished when
  nothing else used their crate, and after a repair a plain mention of the crate is still
  needed (S44). `inventory` itself is not named there. So the central line stays, only less visible.
- **Feature flags.** Uber built a tool that removed about 2,000 stale flags; finding out
  which are stale, and who owns them, was the hard part (S45). In a Cargo
  workspace the flags of all chosen members add up, so one crate can hide what another
  forgot (S46).
- **Deleting.** Meta's remover follows references through the whole graph and deleted over
  100 million lines in five years. What it finds hard is use by name in a string (S47). A
  feature that is reached by typed names is cheaper to remove than one found by text (ours).
- **Crates from a template.** Only generated code did this at scale; see the earlier file.

## Agents working side by side

- Among 747 pairs of open pull requests, 19.8 % of those by one agent clashed and 41.7 % of
  those by two. About 42 % of clashes were a file changed on one side and deleted on the
  other, or added on both (S48). Moving folders makes the first kind (ours).
- Four agents did better than one, 59.1 against 53.1 %, and eight did worse. Separate
  worktrees beat a shared folder (S49).
- Splitting work along the dependency graph, with the hub files set apart, was up to 2.1
  times faster and 35 % cheaper on 28 tasks (S50).
- Cleaner code did not raise the pass rate. It cut tokens by 7 to 8 % and repeated file
  visits by 34 %; one author's employer sells such checks (S51).

None of these studies is about Rust or about waiting for builds.

## What argues against the plan

1. The chain above: the whole app still compiles again for most edits below *work screen*.
2. A move touches many files, and clashes over deleted or doubly added files are common (S48).
3. Each crate brings a test program to link and often makes private names public (S3, S25).
4. The later crates cannot be put back while others stand on them; Servo and TiKV show how
   long a half-done split can last (S22, S26).
5. If the public-face hash lands, a chain costs much less, and part of any port work done
   for speed alone would have been unneeded (ours).

## What nobody seems to have solved

1. **Early stop on stable Rust.** No sound way was found to skip dependents today.
2. **Knowing which crate to give an interface.** Projects choose by eye. We could replay our
   commits, record for each crate whether its public face changed, and multiply by the lines
   above it. The top of that list is where a port pays. A reader of source text is good
   enough for a report and not for skipping a build (S8).
3. **A test that a feature can leave.** No project was found that regularly removes each
   feature in a trial and builds.
4. **Build waiting among many agents.** No measurement was found. Cargo's finer locks are
   unstable, with an open report of two builds blocking each other (S52).

## What stays unproven

- The shares in the first table assume that all lines cost the same and that every crate
  above is built. A replay with single edges removed would settle it: library to Git review,
  work screen to agent hosting, harness to work screen, vault screens to harness.
- Whether our changes leave the public face alone as often as in those five projects.
- The times for nightly tools on our code and on an M5; nothing was built for this file.
- Oxide's and Deno's own accounts of their crate layout were not found in writing.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Large Rust workspaces](https://matklad.github.io/2021/08/22/large-rust-workspaces.html) | matklad, 2021-08-22 | 2026-12-25, part | Repository Apache-2.0 | Flat folders, their range, names | ours | asserted |
| S2 | [Fast Rust builds](https://matklad.github.io/2021/09/04/fast-rust-builds.html) | matklad, 2021-09-04 | 2026-12-25, part | Repository Apache-2.0 | Chain against wide graph; thin generics | ours | asserted |
| S3 | [Compile times and code graphs](https://materialize.com/blog/compile-times-and-code-graphs/) | Dan Harrison at Materialize, 2023-10-27 | 2026-12-25, part | No licence seen; facts only | Three kinds of crate, times, costs | ours | measured |
| S4 | [Tracking issue 158844](https://github.com/rust-lang/rust/issues/158844) | Rust contributors, 2026-12-02 | 2026-12-25, full, api | GitHub terms; facts only | What is missing, overhead | ours | measured |
| S5 | [Goal 722, relink](https://github.com/rust-lang/goals/pull/722) | Rust contributors, 2026-10-30 | 2026-12-25, part, api | MIT | Plan, funding, side effect | ours | asserted |
| S6 | [Organising Bevy projects](https://vladbat00.github.io/blog/001-organising-bevy-projects) | Vlad, 2025-12-22 | 2026-12-25, part | All rights reserved; facts only | Times before and after a split | ours | measured |
| S7 | [Compiler source guide](https://rustc-dev-guide.rust-lang.org/compiler-src.html) | Rust project, undated | 2026-12-25, part | MIT or Apache-2.0 | Central crate, mixed results | ours | asserted |
| S8 | [Cargo issue 14604](https://github.com/rust-lang/cargo/issues/14604) | Zed and Cargo contributors, 2026-05-04 | 2026-12-25, part, api | GitHub terms; facts only | Private changes in five projects; limits of the tool | ours | measured |
| S9 | [Zed crates folder](https://github.com/zed-industries/zed/tree/main/crates) | Zed Industries, 2026-12-25 | 2026-12-25, part, api | GPL and AGPL; folder count only | Folder count | ours | measured |
| S10 | [Zed 46845](https://github.com/zed-industries/zed/pull/46845) | Zed Industries, 2026-01-15 | 2026-12-25, full, api | GPL and AGPL project; description only | Setting types moved out | ours | asserted |
| S11 | [Codex Rust folder](https://github.com/openai/codex/tree/main/codex-rs) | Codex maintainers, 2026-12-25 | 2026-12-25, part, api | Apache-2.0 | Folder count | ours | measured |
| S12 | [Codex 46547](https://github.com/openai/codex/pull/46547) | Codex maintainers, 2026-09-19 | 2026-12-25, full, api | Apache-2.0 | A trait between control and place | ours | asserted |
| S13 | [Materialize source folder](https://github.com/MaterializeInc/materialize/tree/main/src) | Materialize, 2026-12-25 | 2026-12-25, part, api | Source-available; folder count only | Folder count | ours | measured |
| S14 | [uv crates folder](https://github.com/astral-sh/uv/tree/main/crates) | Astral, 2026-12-25 | 2026-12-25, part, api | MIT or Apache-2.0 | Folder count | ours | measured |
| S15 | [rustc compiler folder](https://github.com/rust-lang/rust/tree/main/compiler) | Rust project, 2026-12-25 | 2026-12-25, part, api | MIT or Apache-2.0 | Folder count | ours | measured |
| S16 | [Bevy crates folder](https://github.com/bevyengine/bevy/tree/main/crates) | Bevy contributors, 2026-12-25 | 2026-12-25, part, api | MIT or Apache-2.0 | Folder count | ours | measured |
| S17 | [Ruff crates folder](https://github.com/astral-sh/ruff/tree/main/crates) | Astral, 2026-12-25 | 2026-12-25, part, api | MIT | Folder count | ours | measured |
| S18 | [Ruff contributing](https://github.com/astral-sh/ruff/blob/main/CONTRIBUTING.md) | Astral, undated | 2026-12-25, part, api | MIT | Flat layout; rules in one crate | ours | asserted |
| S19 | [rust-analyzer crates folder](https://github.com/rust-lang/rust-analyzer/tree/master/crates) | rust-analyzer team, 2026-12-25 | 2026-12-25, part, api | MIT or Apache-2.0 | Folder count | ours | measured |
| S20 | [rust-analyzer architecture](https://github.com/rust-lang/rust-analyzer/blob/master/docs/book/src/contributing/architecture.md) | rust-analyzer team, undated | 2026-12-25, part, api | MIT or Apache-2.0 | Named boundaries | ours | asserted |
| S21 | [Splitting Servo's script crate](https://servo.org/blog/2018/08/09/gsoc-generic-servo/) | Servo, 2018-08-09 | 2026-12-25, part | Site repository MPL-2.0; facts only | Size and length of the attempt | ours | measured |
| S22 | [Servo 21371](https://github.com/servo/servo/pull/21371) | Servo contributors, 2024-09-12 | 2026-12-25, part, api | MPL-2.0 project; state only | Closed unmerged | ours | rule |
| S23 | [Servo issue 47192](https://github.com/servo/servo/issues/47192) | Servo contributors, 2026-10-01 | 2026-12-25, part, api | GitHub terms; facts only | No gain in compile time | ours | asserted |
| S24 | [Tokio 0.2](https://tokio.rs/blog/2019-11-tokio-0-2) | Tokio, 2019-11-26 | 2026-12-25, part | No licence seen; facts only | Crates folded together, times | ours | measured |
| S25 | [Scaling multi-crate projects](https://robert.ocallahan.org/2018/10/problems-scaling-large-multi-crate-rust.html) | Robert O'Callahan, 2018-10-25 | 2026-12-25, part | No licence seen; facts only | Size of test programs | ours | measured |
| S26 | [Rust's huge compilation units](https://pingcap.com/blog/rust-huge-compilation-units) | Brian Anderson at PingCAP, 2020-06-22 | 2026-12-25, part | No licence seen; facts only | Aborted extractions | ours | asserted |
| S27 | [Rust 151265](https://github.com/rust-lang/rust/pull/151265) | David Barsky, 2026-01-17 | 2026-12-25, full, api | MIT or Apache-2.0 | Times of a private branch | ours | measured |
| S28 | [Cargo issue 17439](https://github.com/rust-lang/cargo/issues/17439) | Cargo contributors, 2026-12-24 | 2026-12-25, part, api | GitHub terms; facts only | Stop at an unchanged output | ours | asserted |
| S29 | [Rust issue 168154](https://github.com/rust-lang/rust/issues/168154) | Rust users, 2026-12-24 | 2026-12-25, full, api | GitHub terms; facts only | A comment changes the hash | ours | measured |
| S30 | [Rust issue 125418](https://github.com/rust-lang/rust/issues/125418) | Rust contributors, 2026-12-11 | 2026-12-25, part, api | GitHub terms; facts only | State of the experiment | ours | rule |
| S31 | [Rust 156940](https://github.com/rust-lang/rust/pull/156940) | Rust contributors, 2026-12-11 | 2026-12-25, part, api | MIT or Apache-2.0 | What it does; state of review | ours | asserted |
| S32 | [Parallel front end on nightly](https://blog.rust-lang.org/2026/11/16/enabling-parallel-frontend-on-nightly/) | Rust compiler team, 2026-11-16 | 2026-12-25, part | Repository Apache-2.0 | Gains and conditions | ours | measured |
| S33 | [Cranelift goal 2026](https://goals.rust-lang.org/2026/improve-cg_clif-performance.html) | Rust contributors, 2026-02 | 2026-12-25, part | MIT | Zed after an edit | ours | measured |
| S34 | [Cranelift goal 397](https://github.com/rust-lang/goals/issues/397) | Rust contributors, 2025-12-01 | 2026-12-25, part, api | GitHub terms; facts only | Why the goal closed | ours | asserted |
| S35 | [Performance book, build settings](https://nnethercote.github.io/perf-book/build-configuration.html) | Nicholas Nethercote, undated | 2026-12-25, part | MIT or Apache-2.0 | Linker on a Mac | ours | asserted |
| S36 | [Chromium, Apple linkers](https://chromium.googlesource.com/chromium/src.git/+/main/docs/apple_platform_linkers.md) | Chromium, undated | 2026-12-25, part | BSD project | Apple's linker against LLD | ours | measured |
| S37 | [Wild 0.11.0](https://github.com/wild-linker/wild/releases/tag/0.11.0) | Wild maintainers, 2026-10-24 | 2026-12-25, part, api | MIT or Apache-2.0 | State on Mac | ours | asserted |
| S38 | [Compiler performance survey](https://blog.rust-lang.org/2025/09/10/rust-compiler-performance-survey-2025-results) | Rust compiler team, 2025-09-10 | 2026-12-25, part | Repository Apache-2.0 | Complaints, line tables | ours | measured |
| S39 | [Faster compile times](https://corrode.dev/blog/tips-for-faster-rust-compile-times/) | Matthias Endler, 2026-12-19 | 2026-12-25, part | No licence seen; facts only | Default on a Mac | ours | asserted |
| S40 | [Subsecond](https://docs.rs/subsecond/latest/subsecond/) | Dioxus Labs, undated | 2026-12-25, part | MIT or Apache-2.0 | Limits of hot patching | ours | rule |
| S41 | [Tauri issue 12957](https://github.com/tauri-apps/tauri/issues/12957) | Tauri users, 2025-06-11 | 2026-12-25, part, api | GitHub terms; facts only | The request is open | ours | rule |
| S42 | [Factors for merge conflicts](https://merge-conflict-factors.github.io/merge-conflict-factors) | Dias, Borba and Barreto, 2020 | 2026-12-25, part | No licence seen; facts only | Same slice, more conflicts | ours | measured |
| S43 | [inventory](https://github.com/dtolnay/inventory/blob/master/README.md) | David Tolnay, undated | 2026-12-25, full, api | MIT or Apache-2.0 | Why no central list | ours | asserted |
| S44 | [Rust issue 133491](https://github.com/rust-lang/rust/issues/133491) | Rust contributors, 2025-03-21 | 2026-12-25, full, api | GitHub terms; facts only | Entries lost on macOS | ours | measured |
| S45 | [Piranha](https://www.uber.com/blog/piranha/) | Uber, 2020-03-17 | 2026-12-25, part | No licence seen; facts only | Stale flags removed, what was hard | ours | measured |
| S46 | [Cargo, build performance](https://doc.rust-lang.org/nightly/cargo/guide/build-performance.html) | Cargo team, undated | 2026-12-25, part | MIT or Apache-2.0 | Flags add up in a workspace | ours | rule |
| S47 | [Dead code cleanup](https://engineering.fb.com/2023/10/24/data-infrastructure/automating-dead-code-cleanup/) | Meta, 2023-10-24 | 2026-12-25, part | No licence seen; facts only | Lines deleted, what is hard | ours | measured |
| S48 | [Agent pull requests](https://arxiv.org/abs/2607.04697) | George Xu and others, 2026-07-07 | 2026-12-25, part | CC BY 4.0 | Clash rates and kinds | ours | measured |
| S49 | [Asynchronous agents](https://arxiv.org/html/2603.21489v1) | Geng and Neubig, 2026-03-23 | 2026-12-25, part | arXiv default licence; facts only | Number of agents, worktrees | ours | measured |
| S50 | [When parallelism pays off](https://arxiv.org/abs/2606.00953) | Xu Yang and others, 2026-05-31 | 2026-12-25, part | arXiv default licence; facts only | Work split by dependencies | ours | measured |
| S51 | [Code cleanliness and agents](https://arxiv.org/abs/2605.20049) | Trivedi and Schmitt, 2026-05-19 | 2026-12-25, part | arXiv default licence; facts only | Tokens and file visits | ours | measured |
| S52 | [Cargo issue 17508](https://github.com/rust-lang/cargo/issues/17508) | Cargo users, 2026-09-24 | 2026-12-25, part, api | GitHub terms; facts only | Finer locks can block | ours | measured |
