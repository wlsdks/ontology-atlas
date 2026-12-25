---
title: "No test can read or change the keychain of whoever runs it"
doc_type: improvement
status: current
area: agents
date: 2026-12-21
result: "14 lookups in the real login keychain per test run became 0"
---

# No test can read or change the keychain of whoever runs it

## The problem

An agent's sign-in is kept apart from the person's own by giving the agent a folder of its own and
a keychain item of its own. The code that prepares, resets or removes that folder asks macOS's
`security` program whether the item exists, and deletes one it finds. The tests of that code ran
the same commands. One run of the app's Rust tests on a Mac called the real program 14 times, each
a lookup in the login keychain of whoever ran the tests, CI's macOS runner included. No item had
the looked-up name, so nothing was deleted, but a lookup that found one would have been followed
by a delete.

## What we did

Ten places named the program directly. Now one function builds the command
(`src-tauri/crates/agent-hosting/src/acp/isolation/keychain.rs`), and it is compiled only into a build that is not a
test. A test build gets a stand-in from the same name: a script the test installs, which records
each call and answers as the test wrote, or else `/usr/bin/false`, which answers as macOS does for
a missing item. A test in the same folder reads every string literal in the app crate's Rust
source, escapes decoded, and fails when any other file holds the program's name or one of its
keychain verbs, whether the literal sits inside the command, in a constant, at the end of a
path or over several lines. It cannot see a name assembled by a macro (`concat!`,
`stringify!`, `format!`) or at run time, or read from outside the source (`env!`,
`include_str!`, a file): a reviewer still reads a new command builder.

## What it saved

Calls to the real program in one run of the app crate's tests on macOS: 14 before (7 from the
agent check, 3 from setup, 4 from the isolation tests), 0 after, counted on 2026-12-21 on one Mac
by putting a logging script named `security` first on `PATH` and emptying its log before the run.
The suite, 2,052 tests with the guard's own, passes. The
isolation tests now also assert which calls were made, and new ones pin the delete rules.

## What we compared it with

- A logging script first on `PATH` for every run: works, but only for a person who remembers it.
- Passing the program's path in from each caller: ten call sites again, and nothing stops an
  eleventh from naming the real one.

## What it can miss, and when to go back

The scan reads source text, so a command built from pieces at run time, or in another crate, is
not seen. The code that talks to the keychain through the system library (the key store in
`src-tauri/crates/model-calls/src/secrets.rs`) is separate and has its own stand-in. Go back if a test must prove the
real program's behaviour: give that test its own keychain file, never the login keychain.

## Where the idea came from

The repository's own rule that tests do not touch a person's credentials; no outside source.

## Commits or pull requests

Commit `2236d2a5fb` (its body carries the count of 14); the pull request of the integration
branch `integration/rust-follow-ups-2026-12-21`.
