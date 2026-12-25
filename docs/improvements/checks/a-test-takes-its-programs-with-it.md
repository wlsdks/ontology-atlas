---
title: "A test that is killed takes its programs with it"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "7 left programs used about one processor core all day; a killed test now leaves none"
---

# A test that is killed takes its programs with it

## The problem

On 2026-12-25 one Mac with 18 cores was busy without a visible reason. Two samples, 235 and 95 seconds long,
found seven programs that no test needed any more. They used 1.06 and 0.92 cores, which was 18 % and 10 % of all
that was used. Since they began they had taken about 130 minutes of processor time. The oldest had run
for twelve hours.

All seven were small programs that our Rust tests write into a temporary folder. The folders were gone.
Four kinds were among them: a shell with a startup file that never ends, a filter that Git runs, a stand-in
that answers whether someone is signed in, and a stand-in for Claude Code.

## The cause

Such a program waits in a loop until the test writes a file. A test that is killed never writes it. Nobody
closes a program that Git started, because Git goes on when the test is gone. So the loop looks
for a file in a folder that no longer exists, twenty times a second, for ever.

We killed two tests in the middle, twice each. Three of the four times programs stayed: Git and the filter
or hook it waited for.

## What we did

The loop now also asks whether the test still runs (`kill -0` with the number of the test's process), and ends
when it does not. This is in the tests of the started work, the terminals, the signals and the
agent's process. They are the loops on `main` with no end of their own.

A second look the same day killed the tests of the started work seven more times. No loop stayed, but once a hook that
only slept, and its Git, stayed for the rest of ten minutes. It used no processor time. That hook and three more
stand-ins that slept for ten minutes now end with their test as well.

## What it saved

About one core, as long as such programs stay. After the change we killed three tests in the middle, twice each,
and nothing stayed. The number of killed test runs in a day was not counted.

## Does the app leave such programs too?

We tried it with the app's own code for terminals, and found none:

- a shell that loops, in its startup file or in a typed line, ended with its terminal: 12 cases with a normal
  close and 12 where only the terminal was closed;
- a running or a paused stand-in for Claude Code ended when the program that held the terminal was killed: 12
  cases;
- closing a terminal began no new conversation in 168 closings. One of the seven programs had looked like that, and
  we did not find out how it was left.

A startup file that itself refuses the signals to end can still keep its shell. The app sends each program one
request to end and kills none, so that a program can save its work.

## What we compared it with

- **A limit in seconds.** It would do, but it must be longer than the slowest test on a busy computer.
- **A cleaner that ends old programs.** It works after the fact, and must guess whose program it is.
- **A check that refuses such a loop.** The loops look too different for a simple rule, and other files hold the same
  words as data.

## What it can miss, and when to go back

A new test can still write a loop without an end. The endless startup file belongs to a test on a branch that was not
on `main` that day. The sign-in stand-in came to `main` that day and was repaired there 40 minutes later. Look for programs whose folder is gone:
`ps -axo pid,etime,time,command | grep '/T/\.tmp'`.

## Where the idea came from

The owner asked why the computer was busy.

## Commits or pull requests

The pull request that adds this file.
