---
title: "What asks a language model stands in a crate of its own"
doc_type: improvement
status: current
area: architecture
date: 2026-12-25
result: "one changed line to a built test program: 9.0 s to about 1.0 s inside the new crate, 7.9 s to 7.5 s in the rest of the app"
---

# What asks a language model stands in a crate of its own

## The problem

Rust compiles a crate as one piece, so one changed line of the app builds 276,993 lines again, tests included.
Its parts [no longer hold each other in a circle](no-module-of-the-app-reaches-itself.md), so they can leave.

`git` would save a build the most, an estimated 30 %, and `llm`, which asks language models, 11 %. But 68,494
lines must be out before `git` can leave, and 5,094 before `llm`. **The one that saves least went first,
because the others stand on it.**

## What we did

`src-tauri/crates/model-calls` holds the requests, the log of what was sent and the key store: 19,696 lines.
The app's commands stay as thin wrappers. An agent's turn, the other half of `llm`, uses the tools of the open
folder and leaves with them. A planned crate for small helpers was dropped: they share nothing, and crates that
keep their kind existed.

**The trap.** The app's tests keep keys in memory. `cfg(test)` chose that, and it is true only in the crate
under test. Moved as it was, the app's tests could have read and deleted a person's real keys. We saw it before
the move, by listing every such condition. Now a feature that only the app's tests turn on chooses the store,
in the crate's `secrets.rs`. The app's own `src-tauri/src/secrets.rs` closes both sides:

- A test fails if its store is not the one in memory.
- A release with the store in memory does not compile. A debug app with it, left by a build for tests, refuses
  to start: it would say "saved" and lose the key.

**The version.** Requests name the app's version through `CARGO_PKG_VERSION`, which in a new crate silently
means that crate's own (0.1.0, not 2.17.13). The crate now reads the app's manifest, and a test of the app compares them.

## What it saved

One changed line to a built test program, before and after side by side in turn, on 2026-12-25 (Apple M5 Pro,
18 cores, 6 build jobs, debug build). First rounds that only warmed a build are left out: 9.5, 9.0 and 22.6 s.

| Line changed in | Before | After |
|---|---|---|
| the rest of the app | 7.9, 7.9, 7.9 s | 7.5, 7.5, 7.5 s (5 % less) |
| what left | 8.8, 9.1, 9.0 s | 1.1, 0.9 s (about 89 % less) |

**So the rest of the app gains only by the lines that leave**, here 0.4 s for about 20,000. The large gain is
for work inside a crate that left, and only until the app's tests are needed too: they took another 9.4 and 8.1 s.

The plan had set two limits, and both hold, counted in processor instructions, which a busy machine changes little:

| Built | Before | After | Limit |
|---|---|---|---|
| tests after one changed line in what left | 104.8, 102.8 thousand million | 8.7, 8.7 (about 8 %) | a tenth |
| every crate from nothing, once each | 4,146 thousand million | 4,181 (0.8 % more) | 5 % more |

**Our first comparison was wrong.** "Before" ran on a busy machine (load 10), "after" on a calm one (load 3).
Building the app crate from nothing seemed to fall from 50 to 55 s to 35 s, a third. In turn, the one undisturbed round
gave 36.2 and 34.2 s. Another session's build disturbed the other two, so we conclude nothing from them.

## What we compared it with

- The 337 commands are the same. All 7,951 tests are there by name, and seven are new.
- Release builds, opened five times in turn with 2,000 files: 0.46 and 0.47 s at first, 0.48 and 0.48 s again
  (medians); 71,492,048 and 71,508,800 bytes.
- By hand with a local model: a chat, a turn stopped midway, a restart.
- CI's Linux run used a real key store.

One known difference: a clock set before 1970 writes 1970 into the log.

An independent review found no change of behaviour, and three gaps in the guards, now closed. The search for a second way
to a key missed the crate under another name. The debug app above still started. Six lint lines named
functions Windows lacks. We had found a fourth kind ourselves: checks that list the app's folder would have
read nothing of the moved code, **and passed**.

## What it can miss, and when to go back

- **Nobody saved a real key by hand on macOS** after the move.
- On Windows 22 of 5,290 tests failed. The pull request says they fail on `main` too, and that #5280 mends them.
- That the next crates save in proportion to their lines is a belief from this one.

The owner gave the word for them the same evening. Until one stands on this crate, one revert takes it back.

## Where the idea came from

Our own plan: [the app crate and its order](../../architecture/layers.md), 4.4.

## Commits or pull requests

Pull request #5284, slice S39: `ab158bd861` (the move), `393e3f9cb5` (the checks), `01dd66506e` (the review). It gives
the lines, commands, tests, opening times and the walk by hand. The order: `layers.md` 4.4 and decision `ef256d25`.
Build times (`d97b89cb66` against `02aca5393b`), exact sizes and the wrong comparison come from the run's notes,
which are not in the repository.
