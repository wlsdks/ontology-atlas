---
title: "Only the build takes a turn"
doc_type: improvement
status: current
area: process
date: 2027-01-02
result: "waiting for a turn fell from 2,513 to 224 s in a replay of 17 minutes of real work"
---

# Only the build takes a turn

## The problem

Several agents work on one Mac, and one heavy step ran at a time. From 30 December to 2 January the saved
outputs of our check runs hold 180 waits for that turn, 503 minutes together, 32 minutes the longest.
The computer was not busy meanwhile. Measured every two seconds on 2 January, a step that had the turn
used 0.5 to 3.3 of 18 cores on average, and compiled for 29% of the time. The rest were mostly tests that
wait for a clock, for Git or for a program they started.

Who came first did not go first either: the system lets any of the waiting programs in.

## What we did

The turn is for compiling alone. A heavy step finds a `cargo` of ours first on its `PATH`. It asks cargo
to build without running (`--no-run`), gives the turn back, and then runs the tests
(`scripts/lib/cargo-turn.mjs`). `clippy`, `build` and anything it does not know keep the turn to the end.

Other steps run beside it, three at most, while the computer keeps a third of its cores and a quarter of
its memory free (`scripts/lib/heavy-queue.mjs`). A step that measures time runs alone. Who came first goes
first. So there is still one Rust build at a time, as before.

Two checkouts that share a build folder do not test in it at once: one would test the other's programs.

## What it saved

TRIAL

The same 17 minutes of recorded steps, played again with each rule: waiting fell from 2,513 to 224 s, the
longest wait from 468 to 87 s. This is a calculation: it takes what each step used when it ran alone.

Two other repairs of the same day make fewer steps to wait for. A slice is compared with the integration
branch it grew from and not with `main`: one branch tested 2 crates instead of 35. And one run lists every
failure: of 99 finished runs 58 had stopped at a failure, with 16 checks not run in the median.

## What we compared it with

- Two whole steps at once. It gave 8 to 14% more work, and the person heard the fans: both compiled
  ([earlier measurement](heavy-steps-share-the-cores.md)).
- Room for six cores before a step starts, the share a build gets. It took away 45% of the waiting and not
  more, since a step without its build uses about two.

## What it can miss, and when to go back

- A test that fails only when another step runs beside it. CI runs each job alone, so a test that fails
  here and passes there points to this.
- Programs other than cargo that compile, as a Swift build. They are held back by the room alone.
- The fans. If the person hears them again, `ATLAS_HEAVY_SLOTS=1` gives back one step at a time.

## Where the idea came from

GNU make's jobserver and the lock of a build folder in cargo: what is scarce is held only while it is used.

## Commits or pull requests

`docs/ideas/agents-do-not-wait-for-each-other.md` asks what of this Atlas can give to other repositories.
