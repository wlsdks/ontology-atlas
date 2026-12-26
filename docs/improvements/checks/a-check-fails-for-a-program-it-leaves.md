---
title: "A check fails for a program it leaves behind"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "a test that forgets to end its program is red on the author's computer, and the program is ended"
---

# A check fails for a program it leaves behind

## The problem

Programs of finished tests used about one core of a busy Mac for hours
([the count](a-test-takes-its-programs-with-it.md)). Nothing had said so: a test that forgets its program was green.

## What we did

- `pnpm rust:test` gives each run a temporary folder of its own. The tests write their stand-in programs there. After the
  run it looks for programs that come from this folder or work in it.
- Each step of `pnpm checks:changed -- --run` already has a process group of its own. After the step it asks whether the
  group still has a program.

A program gets five seconds to end. One that stays makes the run red. Its number and command are printed, and it is
ended.

Both look only at what they made themselves. A person can still open the folder of a run, in a shell for example. The
first version would have ended that shell: a reviewer tried it. So a program of the folder counts only when the program
that started it is gone, or is left over too. That is so for everything a finished run leaves, and not for
a shell in an open window.

`AGENTS.md` now says it in one line for every agent, also for programs that are started by hand.

## What it saved

Not measured. Its worth is that the next such test is found on the day it is written.

All 7,600 Rust tests ran once with the look, and none left a program. A test planted to leave one passed by itself and
made the run red. Five tests failed for the new folder alone: they filled two files with the first 90 letters of their
path, and with a longer folder name both files were the same. They now use the end of the path.

The look found a real case before it was merged. A test of our command guards uses a stand-in that never answers, and left
nine programs for up to 30 seconds after each run. The stand-in now ends with the test.

Stopping a run by Ctrl-C was one way such programs came to be. We did it twice in the middle of five tests, with the tests
as they were before their repair: 12 programs stayed each time, and the look found and ended all of them.

The look costs nothing noticeable when no program is left: one listing of the programs and of their folders, about
0.3 seconds for a Rust run, and one question to the system for any other step.

## What we compared it with

- **Ending programs by name or age.** It would reach programs of others.
- **A rule about the text of a loop.** The loops look too different.
- **The test runner's own finding of leaks.** It sees only a program that holds the output of its test. It named none of
  199 tests, although some of them leave a program when they are killed.

## What it can miss, and when to go back

- A run that is killed with force cannot look any more. That case is repaired in the tests themselves.
- A program that leaves both the group and the folder, such as a plain `sleep` in a group of its own.
- Windows, and the runs on GitHub that start the test runner directly.

If a tool leaves a helper on purpose, end the helper in the step, or take the look out of that step.

A compile cache (`sccache`) is such a helper. It stays after the build that starts it and keeps working in the temporary
folder of that moment. On 2026-12-26 a run of the Rust tests had started it, the run's folder was removed, and every new
compile on that computer failed with "Failed to create temp dir". `pnpm rust:test` now starts the cache before it makes
the folder. A computer without the cache is not touched.

## Where the idea came from

The owner asked that everything a test starts is always cleaned up.

## Commits or pull requests

The pull request that adds this file.
