---
title: "Builds share their jobs"
doc_type: improvement
status: current
area: process
date: 2027-01-02
result: "Three checkouts checked at once on a quiet Mac were all done after 140 s in the mean and not 157 s, 11% less; one checkout in the mean after 133 s and not 136 s. A busy line with large builds is not measured"
---

# Builds share their jobs

## The problem

Several agents work on one Mac, and one heavy step ran at a time. From 30 December to 2 January the saved
outputs of our check runs hold 180 waits for that turn, 503 minutes together, 32 minutes the longest.
Within one run, each check also waited for the one before it, so a light one stood behind a Rust test that
stood behind another agent.

Our first repair, of the same day, gave the turn to the build alone: tests ran beside the next build. It
took away 78% of the waiting in one round and brought the end forward by 31%. Then the recorder showed what
was left. Of 68 steps that held the turn to compile, 20 compiled nothing and 13 compiled for at most four
seconds, and a build of one second waited 140 s behind a large one. A turn is the wrong shape for that.

## What we did

- **One pool of compile jobs.** Cargo and rustc start a further job only with a token from a pipe, the
  jobserver of GNU make. Every heavy step now names the same pipe (`scripts/lib/build-jobs.mjs`). Builds run
  side by side and share the jobs one build had before, so none waits for another to end.
- **Lanes.** One run does its Rust steps, its script tests and the rest at the same time
  (`scripts/lib/ci/check-lanes.mjs`).
- **One command for one crate.** Named tests of one crate go in one cargo call and not one each.
- **Room and a line.** Up to six steps run while the computer keeps a sixth of its cores and a quarter of its
  memory free, and who came first goes first (`scripts/lib/heavy-queue.mjs`). Contract and script tests are
  counted too: they use as many cores as a build. A step that measures time runs alone.

No check is left out, and a failure in any lane fails the run.

## What it saved

**Little, where nobody else builds.** Three fresh checkouts got a small edit each in the crate `agent-steps`, and
their checks started together. Three rounds of each way ran in turn on 2 January 2027, after one round of each
that was not counted: the old way is commit `21a6c09bd1`, the new one `83d721647d`.

| Seconds | Old way | New way |
|---|---|---|
| Until all three were done, by round | 165, 156, 151 | 149, 138, 132 |
| The same, mean | 157 | 140 (11% less) |
| Until one was done, mean of nine | 136 | 133 (2% less) |
| Cores in use, mean of 18 | 7.1 | 9.1 |

The last one ends sooner and the first one later. Each checkout ran the same nine checks in every round, none
failed and none was taken from an earlier pass; we counted checks and not single tests. No other session held a
place during the six rounds. What other programs used of the processor was not recorded.

Builds hardly stood in each other's way here: at most five compilers were at work at once. The new way has a wait
of its own. In each checkout the rule tests of the Rust lane stood 38 s in the mean for room, and that lane ends
last. Between the fifth and the fiftieth second 8.9 of 18 cores were in use, so the steps were held back more
than the computer asked for. Why is not known yet. The rest is the work of the checks: the tests of `agent-steps`
alone take 113 s of processor time.

**Not measured:** a busy line with large builds, which is where the long waits came from.

An earlier pair of rounds is withdrawn, since a fault of the new way skipped three rule tests in it.

A single run of 27 checks with nothing kept took 40 min 24 s in the morning and 2 min 12 s in the
afternoon. **Do not read that as eighteen times faster**: the first stood in a busy line behind other
sessions, and behind our own trials, while the second ran on a quiet computer. It shows what the line
could cost a run, and nothing about how fast a run is.

## What it costs the computer

Three cold builds of the app's tests, each in an empty folder with the compiler cache off, on a Mac with 18
cores and 48 GB, looked at once a second:

| | |
|---|---|
| Memory of all compilers and linkers, at most | 8.3 GB |
| Free memory, at least | 81% (80% just before) |
| Swap | 2 MB before, 2 MB at most |
| Compilers at once, at most | 12 |

The room let the second build start after 48 s and the third after 81 s, so all three ran together for 84 s,
in which the highest memory and the most compilers were seen. Sessions in older checkouts built and tested
beside them for most of the time, and both figures count theirs too, so this is no measurement of our three
alone. It is also none of speed.

An agent's build in an older checkout knows no pool and may start six compilers of its own beside ours. A
build that was killed took its tokens with it, so the next step makes a new pool, and until the builds
with the old pipe end both count.

Each pool has a name of its own. At first a new one took the old one's name. A step with several builds then
held the old pipe while another step made the new one and left, and a pipe that nobody holds open loses its
tokens: the long step's next build found none and went on with one job. That only made builds slow. Every
result stayed right, so no check could catch it, and two reviews did not. We looked because one of our builds
compiled one crate at a time for three minutes; whether this fault was the cause there is not proved. A test
now takes the tokens after such a change. `pnpm heavy:who` says how many jobs are free and how many compilers
work: none free and hardly a compiler is the sign. To count them we first asked a pipe opened for reading and
writing, and macOS answers 0 to that even when five wait. Ask one opened for reading alone.

The worst case is counted in
[Development checks](../../DEVELOPMENT-CHECKS.md).

## What we compared it with

- Two whole steps at once. It gave 8 to 14% more work, and the person heard the fans: both compiled with a
  full share ([earlier measurement](heavy-steps-share-the-cores.md)).
- The turn to compile, above.
- No turn when nothing compiles, by asking cargo first. Tokens made the question needless.
- Filling the pool again at the end of a stopped step. The step closed the only open end, and the jobs were
  gone once more. It leaves word for the next step now.
- Counting a Rust step as two cores. Its tests use about five, by the use of the whole computer.

## What went wrong on the way

Joining the tests of one crate in one command reported three of four rule tests as passed, and they had never
started. The command was joined after the step that runs it had been read from the first part. The reviewer
found it by looking at what started and not at what was printed; our own test had looked at the text of the
command. It holds what starts now.

## What it can miss, and when to go back

- A test that fails only when another step runs beside it. CI runs each job alone, so a test that fails
  here and passes there points to this.
- Programs other than cargo that compile, as a Swift build. They are held back by the room alone.
- The fans. If the person hears them again, `ATLAS_HEAVY_SLOTS=1` gives back one step at a time, in the
  sessions that set it.
- Once every core is busy, waiting less ends nothing sooner. What is left is work: most of it is the tests
  of the changed crate, and the contract tests that every change runs.

## Where the idea came from

GNU make's jobserver, which cargo and rustc already speak.

## Commits or pull requests

`docs/ideas/agents-do-not-wait-for-each-other.md` asks what of this Atlas can give to other repositories.
