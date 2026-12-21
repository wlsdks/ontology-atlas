---
title: Rust exemplars and current guidance for a large desktop workspace
doc_type: research
status: current
area: architecture
date: 2026-12-21
---

# Rust exemplars and current guidance for a large desktop workspace

**Question.** Which actively developed open-source Rust projects are the best
exemplars for a 36-crate workspace with a Tauri 2 desktop crate, edition 2024 on
Rust 1.100, and what do they and current official guidance do that older Rust
code does not?

**Answer.** Learn from uv, rust-analyzer, gitoxide and Firecracker first: each
states its rules in a file it keeps current in late 2026, and between them they
cover our file, git, parser, error and lint questions (S5, S2, S9, S12). The
widest gap between string-coded errors and what the exemplars and guides do is
the error type: none of those we read chooses plain strings for errors crossing
a boundary. Dropshot makes its error codes part of the API contract (S15);
Tauri's docs call mapping errors to `String` not very idiomatic and suggest a
custom error type serialised as a kind plus a message (S26); Deno attaches a
JavaScript class to each error variant (S16). That such a code is best derived
from the error variant is our reading of these, not a rule any of them states.
The language moved too: twenty releases since 1.80 replace a dozen crates and
idioms that older Rust code still carries (S1).

What is ours: the ranking, the mapping to our nine kinds of code, and the
`mod.rs` count in part D. We read no code to copy; every convention below is
described in our words. Our own code was not inspected for this file. Sources
the citation check did not open are marked "not checked" in the table; a claim
resting only on one of them is marked the same way in the text.

## Part A. Ranked exemplars

Kinds: (1) desktop native side, (2) JSON-RPC tool server over stdio, (3)
confined file work, (4) untrusted document parsers, (5) SQLite index, (6) graph
layout and numeric code, (7) spawning `git`, (8) local embedding model, (9)
errors.

1. **uv** (Astral). Python package manager, about 90 workspace crates. Release
   0.14.0 on 2026-12-17 (S50). MIT or Apache-2.0. Teaches 3, 7, 9 and workspace
   lints.
   - Clippy's configuration bans the `std::fs` and `tokio::fs` functions and
     types by name (S6), and the file crate depends on a wrapper library (S7).
     Our inference: every file access goes through one crate whose errors can
     name the path; uv's files do not state the reason.
   - Lints live once in the root manifest: `pedantic` on at warn with a named
     list of exceptions, plus chosen `restriction` lints such as `print_stdout`,
     `exit` and `get_unwrap`; `unsafe_code` and `unreachable_pub` warn (S7).
   - Git is spawned as a program: its path is found once and cached, inherited
     `GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE` and kin are removed from the
     child, prompts are turned off for fetches (S8). Their contributor rules
     (December 2026) also ask for `#[expect]` over `#[allow]`, let chains over
     nested `if let`, exhaustive `match` without a wildcard so a new variant
     must be handled, and `cargo update --precise` instead of bulk updates (S5).
2. **rust-analyzer** (rust-lang). Nightly release 2026-12-21 (S51). MIT or
   Apache-2.0. Teaches 1, 4, 6, 9 and workspace boundaries.
   - Classes of change by boundary: internal edits, a new `pub` item, or a new
     dependency between crates; a `pub use` re-export is named as the easy way
     to break encapsulation (S2).
   - Preconditions go into types: take the value, not an `Option` of it; check a
     condition and use it in the same place, so the type carries the proof (S2).
   - A long-running process that must not die: analysis cannot fail and returns
     a value plus a list of problems for broken input; each request is wrapped
     in `catch_unwind`; cancellation unwinds and is turned into a typed result
     at the API boundary; tests are data-driven through one helper with
     snapshot expectations and never call the API directly (S3). Tests are
     never `#[ignore]`d and never use `#[should_panic]` (S2).
3. **gitoxide** (GitoxideLabs). Release v0.62.0 on 2026-11-22 (S52). MIT or
   Apache-2.0. Teaches 3, 4, 7, 9.
   - Fuzz every parser and every path that reads untrusted input, and add a
     regression test for each finding before the fix (S9).
   - Errors carry an optional recovery class (cancelled, corruption, resource
     exhaustion, validation, unsupported, unauthenticated, permission denied,
     conflict, not found, retryable); a failed exit status of another program
     is not enough to classify (S10).
   - Long work polls a cancellation predicate; this is required wherever
     temporary files could leak; dropping a result does not stop background
     work (S9). The repository paths in the context handed to a spawned program
     (its git folder and worktree folder) must be absolute, because a consumer
     may change the child's working folder (S11).
4. **Firecracker** (Amazon Web Services). Release v1.19.0 on 2026-12-17 (S53).
   Apache-2.0, per its LICENSE and NOTICE files (S43). Teaches 3, 4, 6, 9 and
   dependency policy.
   - `unsafe` needs two comments: why no safe way exists, and a safety argument
     listing every invariant of the callee; Clippy's
     `undocumented_unsafe_blocks` enforces the second (S12, S13).
   - No `unwrap`: propagate, or `expect` with a comment on why it cannot fail;
     a check followed by `unwrap` is rewritten with `try_into`, `match` or
     `if let` (S12).
   - Numeric casts are linted (`cast_possible_truncation`, `cast_possible_wrap`,
     `cast_sign_loss`), and `cargo-deny` holds a licence allow-list and denies
     yanked, unmaintained and unsound crates (S13, S14).
5. **Dropshot** (Oxide Computer). 0.18.0 released 2026-10-30, last commit
   2026-12-15 (S54, not checked). Apache-2.0 (not checked). Teaches 2 and 9.
   - Inner layers know nothing of the protocol; one boundary trait turns a
     domain error into a response (S15).
   - The boundary error holds a stable error code, a message for the client,
     and a separate internal message for the log; the set of codes is part of
     the published API contract (S15).
   - Status codes are newtypes validated when built, so a success code cannot
     be sent as an error (S15).
6. **Deno**, its `deno_error` crate. Deno v2.9.9 on 2026-12-09 (S55, not
   checked). MIT (not checked). Teaches 1 and 9: a Rust error crossing into
   JavaScript carries a JavaScript class, set by an attribute on each enum
   variant or on the whole enum (or inherited from a wrapped error), plus
   optional extra properties; the crate is meant to be used together with
   `thiserror` (S16).
7. **rmcp**, the official MCP Rust SDK. rmcp 3.16.0 on 2026-12-17 (S56).
   Its LICENSE file says new contributions are Apache-2.0 while contributions
   not yet relicensed stay MIT (S44). Teaches 2.
   - Fuzz targets sit on exactly the untrusted paths: JSON-RPC decode with a
     serialise round trip, the stdio reader and the line codec, both with a
     small maximum line length; the fuzz folder is its own workspace (S17).
   - A written dependency policy: necessity, maintenance, permissive licence,
     transitive count and compile time, optional parts behind features; a
     dependency type re-exported in the public API counts as public API (S18).
8. **Tokio**. tokio 1.55.0 on 2026-12-20 (S57). MIT. Teaches 1: blocking
   tasks are for bounded work; their thread cap is very large, so CPU work
   needs a semaphore or a CPU pool; a loop that never ends belongs on its own
   thread; a started blocking task cannot be aborted and shutdown waits for it
   (S19).
9. **ripgrep and its crates**. 16.0.0 on 2026-11-22 (S58). Unlicense or MIT.
   Teaches 3, 4, 9: library crates hand-write their error enums with context
   variants (with a path, with a line number, with a depth, a symlink loop
   naming both ends, a list of partial failures), and `anyhow` stays in the
   binary; the directory walker does not follow links by default and offers
   depth and file-size limits (S20).
10. **cap-std** (Bytecode Alliance). Last commit 2026-12-08 (S59, not checked).
    Its workspace manifest declares Apache-2.0 with LLVM exception, Apache-2.0
    or MIT, and the repository holds the matching licence files (S45). Teaches
    3: files are opened through a handle to a directory, never by global path;
    a path that climbs out, directly or through a symlink, is refused. Only the
    first directory is opened by plain path. The README claims this; we did not
    read the mechanism (S21).
11. **Zed**. v1.34.0-pre on 2026-12-16 (S60). Mostly GPL-3.0, some Apache-2.0:
    ideas only. Teaches 1: a dropped task cancels its work, so it is awaited or
    detached with its error logged; a fallible result is never thrown away with
    `let _ =`; errors from async work must reach the interface (S22). It is
    also the counter-example on lints (part D).
12. **candle** and **zip**. candle 0.11.0 tagged 2026-06-26, last commit
    2026-12-12 (S61, not checked), MIT or Apache-2.0 (not checked), teaches 8:
    one error enum per core crate whose variants hold structured data
    (operation, expected and actual shapes) and add a path or backtrace on
    request (S24). zip 9.10.0 on 2026-12-18 (S62), MIT, teaches 4: an entry
    name is untrusted, and the safe accessor rejects NUL bytes, absolute paths
    and climbing out of the extraction folder (S25); its README describes
    fuzzing of both reading and writing (S46).

Not found: a current exemplar whose own documents teach SQLite indexing (5) or
deterministic layout code (6) beyond the snapshot testing of rust-analyzer and
uv; insta, the snapshot crate uv prefers, released 1.49.0 on 2026-10-03 (S42,
not checked).

## Part B. Current guidance

Rows for S28, S29, S30, S33, S35 and S36 rest on sources the citation check did
not open: they are not checked. The Microsoft row cites each guideline file we
read.

| Document | Date seen | Errors | Panics | `unsafe` | Async and blocking | Layout and lints | Types, tests, dependencies |
|---|---|---|---|---|---|---|---|
| Microsoft Pragmatic Rust Guidelines (S27) | changelog entry 2026.6 lists 41 new guidelines (S27); last commit 2026-11-30 per GitHub's commit list | Libraries: situation-specific error structs with backtrace, cause and helper methods, any inner kind enum kept private (S63); applications may use one `anyhow`-like type (S64); `From` once, `map_err` only for foreign errors or added context (S65) | Panic means stop; never to report errors; never assume a panic is caught (S66); a detected bug panics (S67) | Only for new abstractions, measured speed, or FFI; written reasoning; Miri (S68) | Long CPU loops in async code yield at intervals (S76) | Workspace lints with all major Clippy groups including `pedantic` at warn (S69); overrides as `#[expect(..., reason)]` (S70); crates flat under one folder (S72); split when in doubt (S74); balanced modules grouped by use, not by kind (S73) | Strongest std type early, `PathBuf` not `String` (S71); syscalls, clocks and files mockable, bounded or chunked handling of external input (S75); glue crates only translate (S77) |
| Rust API Guidelines (S30, not checked) | last commit 2025-07-08 | Error types implement `Error`, `Send`, `Sync`; never `()` as an error | Docs state errors, panics and safety | | | Private fields, sealed traits | Newtypes for static distinctions; functions validate arguments |
| ANSSI secure Rust guide (S29, not checked) | errors chapter 2026-03-23 | One error type per crate wrapping all causes; universal wrappers not in libraries or complex systems | A function panics only when its usage conditions are broken; check indexing or use `get` | No `unsafe` blocks unless needed, wrapped behind a safe interface | | Run the linter; check automatic fixes by hand; keep `overflow-checks` and `debug-assertions` in dev and test profiles | Explicit `checked_`/`wrapping_`/`saturating_` arithmetic where overflow can happen; vet direct and transitive dependencies; audit; lock file committed |
| Google Comprehensive Rust (S28, not checked) | idiomatic part 2025-26; unsafe part 2026-12-18 | Teaches `thiserror` enums and `anyhow` with context side by side | | A safety comment names the requirement and points at evidence a reviewer can check | | | Newtypes, typestate, token types |
| Fuchsia component manager error guide (S38) | undated | No `anyhow`; `thiserror` type per feature; never store an error's text in place of the error | Avoid; never on input from untrusted components; allowed in tests | | | | |
| Clippy README (S31) | 2026-10-16 | | | | | `pedantic` has false positives; `nursery` is unfinished; never enable all of `restriction`; prefer `CARGO_BUILD_WARNINGS=deny` over `-D warnings` because it keeps the build cache | |
| Edition guide, Rust 2024 (S33, not checked) | 2026-08-25 | | | Unsafe operations inside an `unsafe fn` need their own block; references to `static mut` denied; `env::set_var` is unsafe | | Edition 2024 implies resolver 3; a virtual workspace sets it by hand | |
| Cargo book (S34; S35 not checked) | 2026-11-17 | | | | | `[lints.cargo]` with groups; `missing_lints_inheritance` warns on a member that does not inherit workspace lints | Unused-dependency lints; a minimum publish age ignores new releases not yet in the lock file (S35, not checked; the 1.100 release note in S1 says the same) |
| Tauri v2 docs (S26) | 2026-12-09 | Mapping errors to `String` called not very idiomatic; a custom `thiserror` error type suggested, serialised as a kind plus message | | | A command without `async` runs on the main thread unless marked; async commands cannot borrow arguments unless they return `Result` | | |
| Tokio docs (S19) | 2026-10-22 | | | | See part A, item 8 | | |
| Style guide (S36, not checked) | 2025-05-07 | | | | | Style editions follow language editions; 2024 sorts versions numerically. The page still calls 2024 nightly-only, which release notes contradict (S1) | |

Android's Rust pages we opened say nothing on these questions (S41, not
checked); the Fuchsia API rubric is known to us only from a search result, so
its points stay unconfirmed (S39, not checked).

## Part C. Stabilised since 1.80, replacing older patterns

All versions and dates come from the release notes (S1); Clippy lint versions
from the Clippy changelog (S32).
The columns "Replaces" and "How to find" are our reading: which crate or idiom
a new feature makes unnecessary, and a search that finds it.

| Version | Feature | Replaces | How to find the old pattern |
|---|---|---|---|
| 1.80 | `LazyLock`, `LazyCell` (`get` and `force_mut` in 1.94) | `lazy_static!`, `once_cell::sync::Lazy` | grep `lazy_static!\|once_cell::`; Clippy `non_std_lazy_statics` (pedantic, 1.86) |
| 1.80 | `Option::take_if`; `str::trim_ascii` | match plus `take()`; hand trimming | grep `.take()` after a match on the same option |
| 1.81 | `#[expect(lint, reason = "...")]` | `#[allow]` that outlives its cause | Clippy `allow_attributes`, `allow_attributes_without_reason` (restriction) |
| 1.82 | `use<..>` precise capturing | `Captures<..>` trick, `+ '_` on `impl Trait` | grep `Captures<\|impl .* + '_` |
| 1.82 | `Option::is_none_or`; `is_sorted`; `iter::repeat_n` | `map_or(true, ..)`; window checks; `repeat(x).take(n)` | Clippy `unnecessary_map_or` (1.84), `manual_repeat_n` (1.86) |
| 1.82 | `unsafe extern` blocks, `unsafe(..)` attributes, `&raw const`/`&raw mut` | plain `extern` blocks and attributes; `addr_of!` | grep `addr_of!\|#\[no_mangle\]` |
| 1.84 | resolver 3, MSRV-aware | resolver 2 picking versions above `rust-version` | `resolver =` in the root manifest |
| 1.85 | edition 2024; `async` closures | closures returning `Box::pin(async ..)` | grep `Box::pin(async` inside closures |
| 1.86 | trait upcasting | hand-written `as_any` or `as_base` methods | grep `fn as_any\|fn as_dyn` |
| 1.86 | `get_disjoint_mut`; `Vec::pop_if`; `OnceLock::wait` | `split_at_mut` index tricks; `last()` then `pop()` | grep `split_at_mut`; Clippy `manual_pop_if` (1.96) |
| 1.87 | `extract_if` on `Vec` (maps 1.88, B-trees 1.91); `io::pipe` | `retain` plus clone; the `os_pipe` crate | grep `drain_filter\|os_pipe` |
| 1.88 | let chains (2024 only); `cfg(true)` | nested `if let` | Clippy `collapsible_if` (understands let chains from 1.88) |
| 1.89 | `File::lock`, `lock_shared`; `Result::flatten` | `fs2`, `fs4`, `fd-lock` crates | grep those crate names in manifests |
| 1.91 | `strict_*` arithmetic; `Path::file_prefix`; `Duration::from_mins` | `checked_*().expect(..)`; split on the first dot | grep `checked_add(.*).expect` |
| 1.93 | `slice::as_array`; `fmt::from_fn` | `try_into().unwrap()` to arrays; a struct written only to implement `Display` | grep `try_into().unwrap()` |
| 1.94 | `array_windows`; `Peekable::next_if_map`; Cargo config `include` | `windows(2)` then `w[0]`, `w[1]` | grep `windows(2)` |
| 1.95 | `cfg_select!`; `if let` guards in `match`; `Vec::push_mut`; atomic `update` | the `cfg-if` crate; nested `if let` in an arm; `push` then `last_mut().unwrap()`; compare-exchange loops | grep `cfg_if!\|last_mut().unwrap()\|compare_exchange_weak` |
| 1.96 | `assert_matches!` | `assert!(matches!(..))` | grep `assert!(matches!` |
| 1.97 | Cargo `build.warnings` | `RUSTFLAGS=-D warnings`, which Clippy's maintainers say throws away the build cache (S31) | grep CI files for `-D warnings` |
| 1.98 | `bool::ok_or`; `Option`/`Result::map_or_default`; `strip_circumfix`; `Path::is_empty` | `then_some(..).ok_or(..)`; `map(..).unwrap_or_default()` | grep those chains |
| 1.99 | `fs::set_times`, `set_times_nofollow`; `String::from_utf8_lossy_owned`; legacy `std::u32::MAX`-style modules fully deprecated | the `filetime` crate | grep `std::\(u\|i\|f\)\(8\|16\|32\|64\)::` |
| 1.100 | never type `!` (`Infallible` becomes an alias); `core::mem::DropGuard`; `trim_prefix`, `trim_suffix`; `Vec::from_fn`; custom allocators; Cargo `[lints.cargo]` with `unused_dependencies`; minimum publish age | `scopeguard`; `strip_prefix(..).unwrap_or(s)`; `cargo-udeps` or `cargo-machete` | grep `scopeguard\|unwrap_or(s)`; enable the Cargo lint |

Earlier than our window but still common: workspace `[lints]` (1.74) and
inline `const` blocks (1.79); we did not re-read their notes.

Not stable: `std::sync::mpmc` and the one-shot channel are still unstable on the
main branch (S37), so a multi-consumer channel still needs a crate.

## Part D. Where exemplars disagree

- **`anyhow`.** rust-analyzer uses it throughout and asks for `anyhow::Result`
  written in full (S2); Microsoft allows it in applications and crates only the
  application uses (S64); ANSSI keeps such wrappers out of libraries and complex
  systems (S29, not checked); Fuchsia's component manager bans it (S38). The
  `thiserror` author draws the line by intent, not by crate kind (S40).
  gitoxide in 2026 goes a third way: public plumbing APIs return one erased
  error with a recovery class, typed errors only where callers need them (S10).
- **`pedantic`.** uv and Microsoft turn it on with exceptions (S7, S69);
  rust-analyzer leaves it off and sets only the default groups (S4); Zed turns
  off even the `style` group because it slows shipping (S23); Clippy warns of
  false positives (S31).
- **`unwrap` and panics.** uv, Zed and Firecracker avoid `unwrap` (S5, S22,
  S12); Microsoft wants a panic for a detected bug and accepts `unwrap` on a
  poisoned lock (S66, S67); rust-analyzer expects panics and catches them per
  request (S3), which needs unwinding, while Firecracker and uv build release
  binaries with `panic = "abort"` (S13, S7).
- **Unit errors.** The API guidelines forbid `()` as an error (S30, not
  checked); rust-analyzer allows Clippy's `result_unit_err` (S4); Tauri's docs
  show `Result<_, ()>` as a workaround for borrowed async arguments (S26).
- **Files and modules.** Zed prefers fewer, larger files and forbids `mod.rs`
  (S22); Microsoft prefers balanced modules and more, smaller crates (S73,
  S74); uv has about 90 crates (S7). Our own count, not checked by anyone else:
  on 2026-12-21 we listed each default branch's full file tree through GitHub's
  tree interface (none was truncated) and counted paths ending in `/mod.rs`
  against paths ending in `.rs`: rust-analyzer 9 of 1521, uv 20 of 789, Zed 5
  of 1790, Firecracker 73 of 384. The older layout survives in maintained code.
- **Unused dependencies.** Cargo's new lint warns by default (S34);
  rust-analyzer turns it off, and Zed too, because test-only builds give false
  alarms, using another tool instead (S4, S23).
- **Tests.** uv prefers integration tests over unit tests (S5); rust-analyzer
  treats its middle boundary as the one most worth testing and runs slow tests
  only on request (S3); Microsoft asks for mockable system calls (S75).

## What stays unproven

- cap-std's escape protection is the README's claim (S21); its behaviour on
  macOS was not tested.
- Fuchsia's two guides are read through summaries; the rubric rests on a search
  result (S38, S39).
- We read policy files, not the projects' code at large; whether each project
  obeys its own rule everywhere was not checked.
- Nothing here measures our own code. Counting `Result<_, String>` returns,
  `unwrap` calls outside tests, `#[allow]` without reason, and the Part C
  patterns in our workspace would settle which items matter most.

## Sources

| Id | Source | Author, published | Read | Licence or terms | What we took | Words | Strength |
|---|---|---|---|---|---|---|---|
| S1 | [Rust release notes](https://github.com/rust-lang/rust/blob/main/RELEASES.md) | Rust release team, 2026-11-27 | 2026-12-21, part | MIT or Apache-2.0 | Versions, dates and stabilisations 1.80 to 1.100 | ours | rule |
| S2 | [rust-analyzer style](https://github.com/rust-lang/rust-analyzer/blob/master/docs/book/src/contributing/style.md) | rust-analyzer team, 2025-08-16 | 2026-12-21, full | MIT or Apache-2.0 | Change classes, preconditions in types, test and error rules, dependency caution; last-commit date not checked | ours | rule |
| S3 | [rust-analyzer architecture](https://github.com/rust-lang/rust-analyzer/blob/master/docs/book/src/contributing/architecture.md) | rust-analyzer team, 2026-09-01 | 2026-12-21, full | MIT or Apache-2.0 | Failure-free core, catch per request, cancellation, data-driven tests; last-commit date not checked | ours | rule |
| S4 | [rust-analyzer manifest](https://github.com/rust-lang/rust-analyzer/blob/master/Cargo.toml) | rust-analyzer team, undated | 2026-12-21, part | MIT or Apache-2.0 | Workspace lint tables and their reasons | ours | rule |
| S5 | [uv agent rules](https://github.com/astral-sh/uv/blob/main/AGENTS.md) | Astral, 2026-12-09 | 2026-12-21, full | MIT or Apache-2.0 | Panic, lint, match, test and update rules | ours | rule |
| S6 | [uv Clippy configuration](https://github.com/astral-sh/uv/blob/main/clippy.toml) | Astral, 2026-12-17 | 2026-12-21, full | MIT or Apache-2.0 | Banned file APIs and types (the reason is our inference) | ours | rule |
| S7 | [uv manifest](https://github.com/astral-sh/uv/blob/main/Cargo.toml) | Astral, undated | 2026-12-21, part | MIT or Apache-2.0 | Lint groups, profiles, crate list | ours | rule |
| S8 | [uv git module](https://github.com/astral-sh/uv/blob/main/crates/uv-git/src/git.rs) | Astral, undated | 2026-12-21, part | MIT or Apache-2.0 | Git lookup, environment scrubbing, typed git errors | ours | rule |
| S9 | [gitoxide development guide](https://github.com/GitoxideLabs/gitoxide/blob/main/DEVELOPMENT.md) | gitoxide contributors, 2026-12-20 | 2026-12-21, part | MIT or Apache-2.0 | Fuzzing, interruption, blocking work | ours | rule |
| S10 | [gix-error module](https://github.com/GitoxideLabs/gitoxide/blob/main/gix-error/src/lib.rs) | gitoxide contributors, 2026-12-11 | 2026-12-21, part | MIT or Apache-2.0 | Recovery classes for errors | ours | rule |
| S11 | [gix-command module](https://github.com/GitoxideLabs/gitoxide/blob/main/gix-command/src/lib.rs) | gitoxide contributors, undated | 2026-12-21, part | MIT or Apache-2.0 | Repository paths in a child's context are absolute | ours | rule |
| S12 | [Firecracker contributing](https://github.com/firecracker-microvm/firecracker/blob/main/CONTRIBUTING.md) | Firecracker maintainers, 2026-12-09 | 2026-12-21, part | Apache-2.0 (S43) | Unsafe and unwrap rules | ours | rule |
| S13 | [Firecracker manifest](https://github.com/firecracker-microvm/firecracker/blob/main/Cargo.toml) | Firecracker maintainers, 2026-10-27 | 2026-12-21, part | Apache-2.0 (S43) | Lints and panic profiles | ours | rule |
| S14 | [Firecracker cargo-deny](https://github.com/firecracker-microvm/firecracker/blob/main/deny.toml) | Firecracker maintainers, undated | 2026-12-21, part | Apache-2.0 (S43) | Licence allow-list and advisories | ours | rule |
| S15 | [Dropshot error module](https://github.com/oxidecomputer/dropshot/blob/main/dropshot/src/error.rs) | Oxide Computer, 2026-05-15 | 2026-12-21, part | Apache-2.0 (not checked) | Error codes as contract, layered errors; date not checked | ours | rule |
| S16 | [deno_error](https://github.com/denoland/deno_error/blob/main/README.md) | Deno, 2026-09-25 | 2026-12-21, part | MIT (not checked) | JavaScript class per variant or enum, extra properties, used with thiserror; date not checked | ours | rule |
| S17 | [rmcp fuzz targets](https://github.com/modelcontextprotocol/rust-sdk/blob/main/fuzz/README.md) | MCP contributors, 2026-12-08 | 2026-12-21, full | Apache-2.0 and MIT (S44) | Fuzzed decode and line-limited reads | ours | rule |
| S18 | [rmcp dependency policy](https://github.com/modelcontextprotocol/rust-sdk/blob/main/DEPENDENCY_POLICY.md) | MCP contributors, undated | 2026-12-21, part | Apache-2.0 and MIT (S44) | Dependency criteria | ours | rule |
| S19 | [Tokio blocking tasks](https://github.com/tokio-rs/tokio/blob/master/tokio/src/task/blocking.rs) | Tokio contributors, 2026-10-22 | 2026-12-21, part | MIT | Bounded blocking, dedicated threads, shutdown | ours | rule |
| S20 | [ignore crate errors](https://github.com/BurntSushi/ripgrep/blob/master/crates/ignore/src/lib.rs) | ripgrep contributors, undated | 2026-12-21, part | Unlicense or MIT | Context-carrying error variants, walk limits | ours | rule |
| S21 | [cap-std](https://github.com/bytecodealliance/cap-std/blob/main/README.md) | Bytecode Alliance, 2026-12-08 | 2026-12-21, part | Apache-2.0 with LLVM exception, Apache-2.0 or MIT (S45) | Directory handles refuse escaping paths; date not checked | ours | asserted |
| S22 | [Zed agent rules](https://github.com/zed-industries/zed/blob/main/AGENTS.md) | Zed Industries, 2026-12-09 | 2026-12-21, part | GPL-3.0 and Apache-2.0; ideas only | Task cancellation, no discarded results, no mod.rs | ours | rule |
| S23 | [Zed manifest](https://github.com/zed-industries/zed/blob/main/Cargo.toml) | Zed Industries, undated | 2026-12-21, part | GPL-3.0 and Apache-2.0; ideas only | Style group off, few denied lints | ours | rule |
| S24 | [candle errors](https://github.com/huggingface/candle/blob/main/candle-core/src/error.rs) | Hugging Face, undated | 2026-12-21, part | MIT or Apache-2.0 (not checked) | Structured error variants | ours | rule |
| S25 | [zip entry names](https://github.com/zip-rs/zip2/blob/master/src/read/zipfile.rs) | zip-rs maintainers, undated | 2026-12-21, part | MIT | Safe entry names | ours | rule |
| S26 | [Tauri calling Rust](https://github.com/tauri-apps/tauri-docs/blob/v2/src/content/docs/develop/calling-rust.mdx) | Tauri contributors, 2026-12-09 | 2026-12-21, part | MIT | String errors not very idiomatic; custom error with kind and message; where commands run | ours | rule |
| S27 | [Microsoft guidelines changelog](https://github.com/microsoft/rust-guidelines/blob/main/src/changelog/README.md) | Microsoft, 2026-11-30 | 2026-12-21, part | MIT | Release 2026.6 added 41 guidelines; date from GitHub's commit list | ours | rule |
| S28 | [Comprehensive Rust](https://github.com/google/comprehensive-rust) | Google, 2026-12-18 | 2026-12-21, part | CC-BY-4.0 text, Apache-2.0 code | Error crates, newtypes, safety comments; not checked | ours | rule |
| S29 | [ANSSI secure Rust guide](https://github.com/ANSSI-FR/rust-guide) | ANSSI, 2026-05-18 | 2026-12-21, part | Licence Ouverte 2.0 | Error, panic, arithmetic, unsafe and dependency rules; errors chapter and its date not checked | ours | rule |
| S30 | [Rust API Guidelines](https://github.com/rust-lang/api-guidelines) | Rust library team, 2025-07-08 | 2026-12-21, part | MIT or Apache-2.0 | Good error types, never unit errors, newtypes; not checked | ours | rule |
| S31 | [Clippy README](https://github.com/rust-lang/rust-clippy/blob/master/README.md) | Clippy maintainers, 2026-10-16 | 2026-12-21, part | MIT or Apache-2.0 | Lint groups, restriction caution, build warnings | ours | rule |
| S32 | [Clippy changelog](https://github.com/rust-lang/rust-clippy/blob/master/CHANGELOG.md) | Clippy maintainers, undated | 2026-12-21, part | MIT or Apache-2.0 | Versions of lints that spot old patterns | ours | rule |
| S33 | [Edition guide, Rust 2024](https://github.com/rust-lang/edition-guide/tree/master/src/rust-2024) | Rust project, 2026-08-25 | 2026-12-21, part | MIT or Apache-2.0 | Edition 2024 rules; not checked | ours | rule |
| S34 | [Cargo lints](https://github.com/rust-lang/cargo/blob/master/doc/book/src/reference/lints.md) | Cargo team, 2026-11-17 | 2026-12-21, part | MIT or Apache-2.0 | Cargo lint table and groups | ours | rule |
| S35 | [Cargo resolver](https://github.com/rust-lang/cargo/blob/master/doc/book/src/reference/resolver.md) | Cargo team, undated | 2026-12-21, part | MIT or Apache-2.0 | Minimum publish age; not checked | ours | rule |
| S36 | [Style editions](https://github.com/rust-lang/rust/blob/main/src/doc/style-guide/src/editions.md) | Rust style team, 2025-05-07 | 2026-12-21, part | MIT or Apache-2.0 | Style editions; stale wording; not checked | ours | rule |
| S37 | [std sync module](https://github.com/rust-lang/rust/blob/main/library/std/src/sync/mod.rs) | Rust library team, undated | 2026-12-21, part | MIT or Apache-2.0 | mpmc still unstable | ours | rule |
| S38 | [Fuchsia error style guide](https://fuchsia.dev/fuchsia-src/contribute/contributing-to-cf/error_style_guide) | Fuchsia project, undated | 2026-12-21, part | no licence seen; ideas only | No anyhow, no stored error text, no panics on untrusted input | ours | rule |
| S39 | [Fuchsia Rust rubric](https://fuchsia.dev/fuchsia-src/development/api/rust) | Fuchsia project, undated | 2026-12-21, search result | no licence seen; ideas only | Examples use the question-mark operator; not checked | ours | asserted |
| S40 | [thiserror](https://github.com/dtolnay/thiserror/blob/master/README.md) | David Tolnay, 2026-12-16 | 2026-12-21, part | MIT or Apache-2.0 | When to choose thiserror or anyhow | ours | rule |
| S41 | [Android Rust patterns](https://source.android.com/docs/setup/build/rust/building-rust-modules/android-rust-patterns) | Android Open Source Project, undated | 2026-12-21, part | no licence seen; ideas only | nothing; not checked | none | none |
| S42 | [insta](https://github.com/mitsuhiko/insta) | insta maintainers, 2026-10-03 | 2026-12-21, part, api | Apache-2.0 | Release date only; not checked | none | none |
| S43 | [Firecracker licence](https://github.com/firecracker-microvm/firecracker/blob/main/LICENSE) | Amazon Web Services, undated | 2026-12-21, part | Apache-2.0 | LICENSE is Apache 2.0; NOTICE gives SPDX Apache-2.0 | none | rule |
| S44 | [rmcp licence](https://github.com/modelcontextprotocol/rust-sdk/blob/main/LICENSE) | MCP contributors, undated | 2026-12-21, part | Apache-2.0 and MIT | New contributions Apache-2.0; unrelicensed ones stay MIT | ours | rule |
| S45 | [cap-std manifest](https://github.com/bytecodealliance/cap-std/blob/main/Cargo.toml) | Bytecode Alliance, undated | 2026-12-21, part | Apache-2.0 with LLVM exception, Apache-2.0 or MIT | Declared licence expression; licence files present | none | rule |
| S46 | [zip README](https://github.com/zip-rs/zip2/blob/master/README.md) | zip-rs maintainers, undated | 2026-12-21, part | MIT | Fuzzing of reading and writing | ours | rule |
| S50 | [uv releases](https://github.com/astral-sh/uv/releases) | Astral, 2026-12-17 | 2026-12-21, part, api | MIT or Apache-2.0 | Release 0.14.0 | none | none |
| S51 | [rust-analyzer releases](https://github.com/rust-lang/rust-analyzer/releases) | rust-analyzer team, 2026-12-21 | 2026-12-21, part, api | MIT or Apache-2.0 | Nightly release date | none | none |
| S52 | [gitoxide releases](https://github.com/GitoxideLabs/gitoxide/releases) | gitoxide contributors, 2026-11-22 | 2026-12-21, part, api | MIT or Apache-2.0 | Release v0.62.0 | none | none |
| S53 | [Firecracker releases](https://github.com/firecracker-microvm/firecracker/releases) | Firecracker maintainers, 2026-12-17 | 2026-12-21, part, api | Apache-2.0 | Release v1.19.0 | none | none |
| S54 | [Dropshot changelog](https://github.com/oxidecomputer/dropshot/blob/main/CHANGELOG.adoc) | Oxide Computer, 2026-10-30 | 2026-12-21, part | Apache-2.0 (not checked) | Release 0.18.0; dates not checked | none | none |
| S55 | [Deno releases](https://github.com/denoland/deno/releases) | Deno, 2026-12-09 | 2026-12-21, part, api | MIT (not checked) | Release v2.9.9; not checked | none | none |
| S56 | [rmcp releases](https://github.com/modelcontextprotocol/rust-sdk/releases) | MCP contributors, 2026-12-17 | 2026-12-21, part, api | Apache-2.0 and MIT (S44) | Release 3.16.0 | none | none |
| S57 | [Tokio releases](https://github.com/tokio-rs/tokio/releases) | Tokio contributors, 2026-12-20 | 2026-12-21, part, api | MIT | Release 1.55.0 | none | none |
| S58 | [ripgrep releases](https://github.com/BurntSushi/ripgrep/releases) | ripgrep contributors, 2026-11-22 | 2026-12-21, part, api | Unlicense or MIT | Release 16.0.0 | none | none |
| S59 | [cap-std commits](https://github.com/bytecodealliance/cap-std/commits/main) | Bytecode Alliance, 2026-12-08 | 2026-12-21, part, api | Apache-2.0 with LLVM exception, Apache-2.0 or MIT (S45) | Last commit date; not checked | none | none |
| S60 | [Zed releases](https://github.com/zed-industries/zed/releases) | Zed Industries, 2026-12-16 | 2026-12-21, part, api | GPL-3.0 and Apache-2.0 | Release v1.34.0-pre | none | none |
| S61 | [candle commits](https://github.com/huggingface/candle/commits/main) | Hugging Face, 2026-12-12 | 2026-12-21, part, api | MIT or Apache-2.0 (not checked) | Last commit and tag dates; not checked | none | none |
| S62 | [zip releases](https://github.com/zip-rs/zip2/releases) | zip-rs maintainers, 2026-12-18 | 2026-12-21, part, api | MIT | Release 9.10.0 | none | none |
| S63 | [M-ERRORS-CANONICAL-STRUCTS](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/libs/ux/M-ERRORS-CANONICAL-STRUCTS.md) | Microsoft, undated | 2026-12-21, part | MIT | Error structs with backtrace, cause, helpers; inner kind private | ours | rule |
| S64 | [M-APP-ERROR](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/apps/M-APP-ERROR.md) | Microsoft, undated | 2026-12-21, full | MIT | Applications may use one anyhow-like type | ours | rule |
| S65 | [M-FROM-ERROR](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/libs/ux/M-FROM-ERROR.md) | Microsoft, undated | 2026-12-21, part | MIT | From once; map_err for foreign errors or context | ours | rule |
| S66 | [M-PANIC-IS-STOP](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/correctness/M-PANIC-IS-STOP.md) | Microsoft, undated | 2026-12-21, full | MIT | Panic means stop; poisoned-lock unwrap allowed | ours | rule |
| S67 | [M-PANIC-ON-BUG](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/correctness/M-PANIC-ON-BUG.md) | Microsoft, undated | 2026-12-21, full | MIT | Detected bugs panic; parsing returns Result | ours | rule |
| S68 | [M-UNSAFE](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/correctness/M-UNSAFE.md) | Microsoft, undated | 2026-12-21, part | MIT | Valid reasons for unsafe; Miri | ours | rule |
| S69 | [M-STATIC-VERIFICATION](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/universal/M-STATIC-VERIFICATION.md) | Microsoft, undated | 2026-12-21, part | MIT | Lint groups including pedantic; tools | ours | rule |
| S70 | [M-LINT-OVERRIDE-EXPECT](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/universal/M-LINT-OVERRIDE-EXPECT.md) | Microsoft, undated | 2026-12-21, full | MIT | expect with reason over allow | ours | rule |
| S71 | [M-STRONG-TYPES](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/libs/resilience/M-STRONG-TYPES.md) | Microsoft, undated | 2026-12-21, full | MIT | PathBuf over String | ours | rule |
| S72 | [M-CRATES-FLAT-FOLDER](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/project/M-CRATES-FLAT-FOLDER.md) | Microsoft, undated | 2026-12-21, full | MIT | Crates as siblings in one folder | ours | rule |
| S73 | [M-BALANCED-MODULES](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/libs/ux/M-BALANCED-MODULES.md) | Microsoft, undated | 2026-12-21, full | MIT | Modules grouped by use | ours | rule |
| S74 | [M-SMALLER-CRATES](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/universal/M-SMALLER-CRATES.md) | Microsoft, undated | 2026-12-21, part | MIT | Split the crate when in doubt | ours | rule |
| S75 | [M-MOCKABLE-SYSCALLS](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/libs/resilience/M-MOCKABLE-SYSCALLS.md) | Microsoft, undated | 2026-12-21, part | MIT | Mockable I/O; bounded handling of external input | ours | rule |
| S76 | [M-YIELD-POINTS](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/performance/M-YIELD-POINTS.md) | Microsoft, undated | 2026-12-21, part | MIT | Yield in long async CPU loops | ours | rule |
| S77 | [M-FFI-TRANSLATES](https://github.com/microsoft/rust-guidelines/blob/main/src/guidelines/ffi/M-FFI-TRANSLATES.md) | Microsoft, undated | 2026-12-21, part | MIT | Glue crates only translate | ours | rule |
