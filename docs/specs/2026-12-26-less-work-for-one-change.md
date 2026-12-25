---
title: One change costs a tenth to check
doc_type: spec
status: draft
area: process
date: 2026-12-26
decisions: []
---

# One change costs a tenth to check

## Decision

Build, one hypothesis at a time. The owner asks that checking one Rust change cost nine tenths less, and that nothing
of today be kept only because it is there. Cutting the app crate (S40) goes on beside this: its lines gave 11 %
fewer lines and 4 to 7 % cheaper edits in the rest of the app, so it cannot do this alone.

## What must happen, and nothing else

To know that one change is right, a computer has to do four things, once each:

1. compile the code that changed, and what uses its changed surface;
2. link the test programs that hold it;
3. run each test whose answer could be another one now;
4. say so to everyone who asks about the same content.

Before the third, one question comes first: does the test have to exist? It does when it holds a promise that no other
test, type or lint holds.

All other work is waste: a test that only repeats another, a compile of what did not change, a test whose code and data did not change, a second
question with a known answer, waiting, and starting programs that only start another one.

## Where the work goes today

Measured on 2026-12-25 and 26, on an M5 Pro with 18 cores. Processor seconds of three of the last 20 landed changes, in
a warm folder (the first two hold most of it, so the shares are a first sight):

| | Clippy | Building tests | Running tests | Windows lint |
|---|---|---|---|---|
| all three, 2,537 s | 3 % | 20 % | 73 % | 3 % |
| `a89554df94`, one file of the app, 118 s | 14 % | 17 % | 58 % | 11 % |

- `65ef96830b` changed two test files, and 2,085 tests ran for 800 s.
- Of the instructions to build tests, 86 %, 98 % and 0 % went to crates compiled from nothing in a warm folder.
- 76 tests of the app, every fortieth: 198 ms each on average, 24 ms at the median. The dearest tenth holds 59 %, and
  most of it are tests that make real Git repositories. To start the test program costs 5 ms, so that is not it.
- 77 tests of `git::`, `work_status::` and `workarounds::` (every twentieth) start Git 3,329 times: 43 for each test, at
  6.6 ms of all they use for each start. Without the one test of 1,041 starts, the product starts 1,829 and the test
  itself 459.
- Of 1,890 starts by the product in 51 such tests, 1,002 ask in the same words as an earlier one, but only 572 (30 %)
  while nothing on disk had changed. It starts Git 6.9 times for each state of the repository. So an answer that is
  kept saves 30 % at most, and one reading for each state 85 % at most.
- A start of Git that does nothing (`--version`) uses 3.5 ms of processor, and one that answers `rev-parse HEAD` 3.9.
  `/usr/bin/true` uses 0.8. For a light question about nine tenths is the start and not the answer.
- 61 % of the processor time of 1,151 Git tests is spent in the kernel.
- One discard asks `status`, `ls-files`, `config`, `check-attr` and `diff` again for each thing it judges.
- 12 of 19 full Rust runs in CI on 2026-12-25 were red. Of six read, five failed by a test of two seconds on the
  clock, two by a test that waits for a notice, three by one real fault. The clock says how busy a machine is, not
  whether a change is right.
- `/usr/bin/git` is Apple's launcher: 10.7 ms a call, the Git behind it 3.8 ms. The app asks the second (`program.rs`); its tests did not.
- 101 of 282 recorded landings ended without a merge. 61 of their 108 hours were waiting for a turn.
- On 2026-12-26 a check of 608 s waited about 300 s for other heavy work of the same session.

## Hypotheses

The sum that would make it: 118 s become about 14 (H2 leaves about 10, H4 2, H3 2, H5 0). Every figure under
*Expected* is an estimate until its row says measured. *Replace* is the way that keeps nothing of today.

| | Waste | Change | Replace instead | Expected | Dropped when |
|---|---|---|---|---|---|
| H12 | tests that hold no promise of their own | break the code each of the dearest tests guards; one that is never the only one to fail goes, or its case joins a cheaper test | a type that makes the fault impossible | the dearest tenth holds 59 % of the sample | a fault that `main` once had is no longer caught |
| H1 | a launcher before every Git of a test | the runner puts the Git behind it first | — | measured: 16 % less for 1,151 Git tests | a test fails by it |
| H2 | tests that cannot answer otherwise | a key for each test, over the code and data it reaches | a build system that keeps test results (Buck2, Bazel) | running 80 to 90 % less | one planted fault is missed |
| H3 | the same source compiled for clippy and again for tests | one compile by the lint's driver | lints in CI alone | clippy's share | a lint or a test is lost |
| H4 | the whole app compiled for one line | S40 and S41 | — | a tenth, inside a crate that left | see `migration.md` |
| H5 | the Windows lint of code no `cfg` divides | run it only where the change can differ there, else in CI | CI alone | its share | a Windows fault reaches `main` that the lint names |
| H6 | crates compiled from nothing for another `-p` choice or a new worktree | one fixed selection of features for every command; a store of compiled crates, with a folder for each worktree | a build system for all worktrees | most of 86 to 98 % | a new worktree's first build gets dearer, or a stale result is seen once |
| H7 | a press asks Git the same things over and over; a test pays for each | one reading of the repository for one press, which every judgement of it shares, and a new one after each write | the rule apart from Git: facts in, a plan out, tested on values; Git only at the two ends | up to 85 % fewer starts, in the app as well | a judgement needs a fact newer than its press's reading |
| H8 | the same content checked in the slice, at the push, at the landing, in CI and on `main` | one answer for one content | — | not known | an answer is reused for other content |
| H9 | landings that end without a merge | find what ends them, by count | — | not known | the causes are all real faults |
| H11 | tests whose answer changes with no change: a clock, a race | count work (names asked, programs started) in place of seconds | — | the red runs it caused, each run again in full | a slowdown lands that only the clock would show |
| H10 | waiting for our own heavy work | one heavy job for one session | — | waiting, not work | — |

**What the first day showed** (2026-12-26). No change has been checked for a tenth yet, and nothing below is shipped but what says so.

| | Seen | State |
|---|---|---|
| H1 | 1,325 s became 1,109 s of processor time | on `main` |
| H2 | on 15 small crates a fault picked 427 to 508 of 1,972 tests, but they hold half of the time: the same 402 tests are picked for every change, since what they read is known only by crate. Without them it picked 0.1 to 1.4 % | 3 of 13 named faults tried, none missed, but only one of them made a test fail: no proof. Next: write down once which files each test really opens |
| H6 | asking for one crate alone compiles a median of 54 units again that `--workspace` has; over 61 crates 1,783 units against 1,021 | to do: one selection for every command |
| H6 | `site-data`, a program only tests use, was built as one that ships: 307 s in a new worktree, 68 s as the tests are built | in the areas' branch |
| H7 | one discard starts Git 99 times over six kinds of changed file. The first reader gave up each time and saved none | the likely cause is corrected, no run has shown it |
| H10 | with one slot, the step in it was given twice the workers; a stopped step's compilers ran on without a slot | the first on `main`, the second in the areas' branch |
| H12 | 2,040 tests of the app reach the same code of ours as another test, 711 less than another. With other input that is often a real test, so this is where to look and no verdict | list only |
| H12 | the other way round: with `#` taken from the marks that force quotes, 463 tests passed. Atlas reads the text back whole all the same; another YAML reader would drop what follows ` #` | one line in a test holds it |

**The bench** (B1), our own idea for H6 and H8. Worktrees hold text and never compile. One warm checkout at one path
compiles and tests for all, one request after another; the answer is kept by content, and the slice, the push and the
landing only ask for it. What went wrong in our test of 2026-12-19 cannot, since a changed file is always written anew at one
path. In three toy worktrees 192 turns gave no stale answer, and the control, which kept old file times, gave 2 in 12. Not
tried on this repository. Before it may answer for one, it needs: a lock without a time limit, a refusal when a build
reads an ignored file, the end of the whole process group, no answer kept after a retry, the release of macOS in the
key, and a full run from nothing in CI, which also builds each crate alone.

Where nine tenths can be expected, once H2 knows the files of each test: a leaf crate, and a change to tests alone. Not in the
app crate, whose test program alone takes 20 of 118 s to build, nor below the MCP server, 230 of whose 328 tests
start a program we build. So S40 is a condition of this plan and not a rival.

The order: whether a test is needed (H12), what it costs when it runs (H7, H1, H11), when it runs (H2), and then
the building (H3 to H6). H2 is tried first where it can fail: planted faults through a direct call, a trait object, a table, a file read at
run time and a child program. One miss narrows or ends it.

H7 is the root under H2: a test that need not run costs nothing, but one that runs should cost what its question
costs. It is also the design rule for new code: what decides stands apart from what asks Git.

## Not tried by anyone here yet

Each gets a probe of about an hour before it may cost more. One that shows nothing is struck out here.

| | Idea | Probe |
|---|---|---|
| U1 | one Git that stays for a press and answers many questions | the questions of one discard, asked of one process |
| U2 | test repositories with fixed names and times have the same object ids in every test, so an answer about an id is true in all of them | how many starts ask only about ids |
| U3 | a test's Git answers recorded once and played back; the real Git asked again when the test, the code it reaches or Git changes | one module of tests, with a planted fault |
| U4 | tests that work in memory and not on the disk | the same tests with their temporary folder on a memory disk |
| U5 | the test most likely to fail runs first, so that a wrong change is known early | the failures of the last weeks, replayed in that order |
| U6 | `posix_spawn` in place of `fork` where one of our options forces the second (0.8 and 1.4 ms) | count which starts take which way |

## How it is judged

The same landed changes, before and after in turn, in processor seconds and instructions. The mark is a tenth at the
median. Each hypothesis ends in one line below, kept or dropped, also when it failed; the whole gets one post in
`docs/experiments/` by the `tech-writer`. What other teams did, with its terms, goes to `docs/research/`.

## What must not get weaker

Fixed on 2026-12-26, before any result. A gain that breaks one line of this table is not a gain.

| What could weaken | How it is looked for | Mark |
|---|---|---|
| faults caught | faults planted in each kind of code, and the faults `main` really had, replayed before and after | every one that was caught still is |
| a person's work | a file, index or branch changed between a reading and the write that rests on it | the write is refused, as today |
| the app itself | start time, memory, size and the time of the Git presses, the same build pair in turn | none more than 5 % worse |
| a first build, in a new worktree and in CI | processor time from nothing | at most 5 % dearer |
| Windows and Linux | the same tests there | as many run and pass; a part that works on macOS alone says so |
| the way back | one switch that runs everything | a full run on `main` stays, and its misses are counted |
| the cost of keeping it | lines, dependencies and rules added against those removed | said beside the gain |

## Making it public

The owner wants a method of our own that others can use. It is published when three things hold: the marks above are
met on at least 20 landed changes; the part called new was looked for in earlier work, which is named and thanked
where it came first (choosing tests by what they reach is not new); and a stranger can repeat the figures from the
repository alone. What did not work is told as well. Where it is published outside the repository, and when, is
the owner's to say.

## What it must leave

The owner's terms of 2026-12-26: neither today's design nor one that others made has to be kept, if another does better.

- One page in `docs/architecture/` that a newcomer can explain after one reading: one picture, what each part does, and
  why a change reaches only the parts it does.
- Beside it the figures before and after, by the same command: processor seconds, minutes waited, tests run and crates
  compiled for one change; for an edit in the app, in an area crate and in a test alone; in a warm and in a new worktree.
- The cases it was tried on, those where it does not help included.

## Revisions

- 2026-12-26: H4 measured ([the post](../experiments/2026-12-26-what-cutting-the-app-crate-bought.md)): 0.21 of the time and 0.12
  of the instructions inside a crate that left, not a tenth. A real change now compiles 58 units where it compiled 10,
  so what makes an edit low down compile every crate above it is the next cause to look for.
- 2026-12-26: first results and the bench added. H2 alone halves the time; the order stays.
- 2026-12-26: H6 no longer shares one build folder. Cargo compares file times, so a worktree that takes its turn can
  build nothing and run another one's code; our own test of 2026-12-19 met it too.
- 2026-12-26: H2 ships in the shadow first. It runs everything and writes down what it would have left out; it leaves
  out nothing before two weeks without a miss.
- 2026-12-26: written, before anything but H1 was tried.
