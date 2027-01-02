---
title: "Only the build takes a turn"
doc_type: improvement
status: current
area: process
date: 2027-01-02
result: "six Rust steps of three sessions waited 41 s together in place of 190, and were all done in 86 s in place of 126"
---

# Only the build takes a turn

## The problem

Several agents work on one Mac, and one heavy step ran at a time. From 30 December to 2 January the saved
outputs of our check runs hold 180 waits for that turn, 503 minutes together, 32 minutes the longest.
Seen every two seconds on 2 January, the step that had the turn compiled for about a third of that time.
For the rest it ran its tests, or prepared, and nobody else could compile.

Who came first did not go first either: the system lets any of the waiting programs in.

## What we did

The turn is for compiling alone. A heavy step finds a `cargo` of ours first on its `PATH`. It asks cargo
to build without running (`--no-run`), gives the turn back, and then runs the tests
(`scripts/lib/cargo-turn.mjs`). `clippy`, `build` and anything it does not know keep the turn to the end.

Other steps run beside it, three at most, while the computer keeps a sixth of its cores and a quarter of
its memory free (`scripts/lib/heavy-queue.mjs`). A Rust step counts for five cores, what its tests use, and
any other for six. A step that measures time runs alone. Who came first goes first. So there is still one
Rust build at a time, as before.

Two checkouts that share a build folder do not test in it at once: one would test the other's programs.

## What it saved

Three checkouts ran two Rust test steps each, all started at once, with real builds on an 18-core Mac.
Other sessions were at work, so the two ways ran one after the other, in turn:

| Round | Waited, all steps together | All six done | Cores busy |
|---|---|---|---|
| one step at a time | 157 s | 109 s | 7.6 |
| only the build takes a turn, a Rust step counted as two cores | 8 s | 83 s | 11.6 |
| one step at a time | 190 s | 126 s | 10.7 |
| only the build takes a turn, counted as five, as it is now | 41 s | 86 s | 10.7 |

The waiting fell by 78% with the rule as it is now, and the work was done 31% sooner. That is one round.
The second figure is the one a person feels, and it is much smaller, because tests that run side by side
slow each other down: one crate's took 22 s alone and 37 s beside others. No test failed in these rounds.

Seven recorded minutes, in which 13 steps of several sessions came at once, went through both programs
again, ten times as fast and with a cargo that only waits for as long as each build and each test had taken:
1,997 s of waiting became 840, the longest 470 became 140. Ten times as fast also makes the start of a
program count ten times, so the true figure is lower. With one build at a time it cannot fall under 258 to
534 s in these minutes, by how much of a step is counted as building: what is left is builds that wait
for builds.

Two other repairs of the same day make fewer steps to wait for. A slice is compared with the integration
branch it grew from and not with `main`: one branch tested 2 crates instead of 35. And one run lists every
failure: of 99 finished runs 58 had stopped at a failure, with 16 checks not run in the median.

## What we compared it with

- Two whole steps at once. It gave 8 to 14% more work, and the person heard the fans: both compiled
  ([earlier measurement](heavy-steps-share-the-cores.md)).
- Room for six cores before a step starts, the share a build gets, with a third of the computer free. It took
  away 45% of the waiting in a trial with real builds: light checks alone used 11.5 of 18 cores in the
  median, so nearly every step waited for room.
- Counting a Rust step as two cores. It waited least, and was our mistake: looking every two seconds misses
  the short programs tests start. By the use of the whole computer a run of tests takes about five.
- Five or eight places. They changed nothing: 778 and 831 s against 840.
- The shortest build first. It would take away another third of what is left, and a long build could wait for
  ever; not built.

## What it can miss, and when to go back

- A test that fails only when another step runs beside it. CI runs each job alone, so a test that fails
  here and passes there points to this.
- Programs other than cargo that compile, as a Swift build. They are held back by the room alone.
- The fans. If the person hears them again, `ATLAS_HEAVY_SLOTS=1` gives back one step at a
  time, in the sessions that set it: such a step starts beside nothing, but a session without it may start
  a step beside that one.

## Where the idea came from

GNU make's jobserver and the lock of a build folder in cargo: what is scarce is held only while it is used.

## Commits or pull requests

`docs/ideas/agents-do-not-wait-for-each-other.md` asks what of this Atlas can give to other repositories.
