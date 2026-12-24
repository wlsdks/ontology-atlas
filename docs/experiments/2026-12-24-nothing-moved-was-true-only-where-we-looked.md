---
title: "Nothing moved, but only where we looked"
doc_type: experiment
status: historical
area: gate
id: 2026-12-24-nothing-moved-was-true-only-where-we-looked
date: 2026-12-24
subjects:
  - map layout
  - secret guard
  - same-as-before proof
method: incident
metrics:
  wrong_same_as_before_claims: 2
  places_compared_first: 59842
  places_opened_compared_first: 0
  concepts_moved: 247
  concepts_in_folder: 390
  places_compared_second: 314649
  places_opened_compared_second: 113284
  names_compared_first: 2400
  names_compared_second: 2884
  names_weaker_found: 22
  names_compared_third: 28843
  names_weaker_left: 0
verdict: fixed
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; implementer: opus high; code-reviewer: opus unrecorded"
  ci_runner: none
  base_commit: "f3ddaa66365553e8339a18744f8493004d4a6737"
links:
  - docs/experiments/2026-12-22-asking-what-a-plan-takes-for-granted.md
---

# Nothing moved, but only where we looked

## Question

We made two pieces of code faster and compared each with its old version. Both
times we wrote "the same as before", and both times that was wrong. What did the comparisons
leave out? One compared 59,842 places and none of them was in a folder that
had just been opened. The other had none of the odd inputs where the two
versions differ.

## Why it mattered

"Same answers, only faster" is the claim that lets a change through with a
light review. If it is false, a person sees a map that has moved, or text that
should have stayed hidden.

## Method

Each comparison ran the old and the new code on made-up input and counted the
answers that differed. We read back, in the working session's transcript, what
each one covered, how the error came out and what the second comparison did.

**Environment:** one 18-core Mac, shared with other work. Load was not sampled
for these comparisons; they count answers, not time. The base commit is the
old version of the map code.

## Results

**Case 1: where things stand on a map.** A change made saving faster (100
projects, each given a new domain: 623 to 90 ms). The comparison built 60
made-up folders, opened each one and saved it three times. It wrote down
places only after a save. All 59,842 were the same, and `4ef32cab65` said
that every place was the one the old code found.

About ten minutes later a test about names failed on a folder of 30 projects.
Comparing the opened folder before and after the change showed that 247 of its
390 concepts had moved. The cause was a tie. When two places cost the same,
the first one wins, and the change had altered which came first.

**Case 2: which text must stay hidden.** The app does not show text that came
from a secret file, also when it was moved to another file. A faster way to
follow that in the Git® history gave the same answer as the old way for 2,400
file names, from six made-up histories and four ranges of our own.

A reviewer, only by reading, suspected a gap: a name that Git does not find
again when it is handed back. The builder then generated histories at random.

| Comparison | Compared | Worse than the old code |
|---|---|---|
| Map, first | 59,842 places, all after a save | 0 |
| Map, the folder of 30 projects | 390 concepts, just opened | 247 moved |
| Map, after the fix | 314,649 places, 113,284 of them just opened | 0 |
| Guard, first | 2,400 names | 0 |
| Guard, 400 random histories | 2,884 names | 22 shown that the old code hid |
| Guard, after the fix, 4,000 new histories | 28,843 names | 0 |

The last guard run hid 82 names more than the old code did. In the last map
run the largest difference was about 0.00000000002 map units: rounding.

The first map comparison also had at most 14 projects in a folder. The second
had up to 41 in the random folders and 1,000 in the regular ones.

## What we changed

- `36521e3a0d` restores the order of equal places, with a test for the tie,
  and says in its message that the earlier one was wrong.
- `6c3812357a` sends the two odd cases through the old, slow way. A small
  fixed set of histories now compares both ways in a test.
- `e332308b35` corrects the note that claimed 2,400 equal answers.

We wrote no new general rule. From these two cases we believe that a proof of
"nothing changed" should name:

1. **Every way in.** Here: opening and saving.
2. **The count for each way.** A line "opened: 0" would have shown the gap.
3. **Ties.** Any "take the best" has them, and order decides.
4. **Sizes on both sides of a limit,** not only small ones.
5. **Ugly input:** odd names, missing data. Random input reached what six
   made-up histories did not.

## What it does not show

- **That the new versions are right.** They match the old ones on this input.
  An old mistake stays.
- **That nothing else differs.** Random folders and histories follow our
  generator, and the builder wrote it.
- **Whether the first map comparison would have caught the fault** had it also
  written down the opened folders. Its largest had 14 projects, not 30. Not tried.
- **How often such claims are wrong.** We looked at two because they had
  failed, not at all of them.

Both faults were found before the branches landed, so no released version had
them.

## Sources

- Bodies of `4ef32cab65`, `36521e3a0d`, `44c1253605`, `6c3812357a` and
  `e332308b35`.
- The working session's transcript: both comparison programs with their
  output, the reviewer's report, the failing test and its time.
- The saved outputs of the map comparisons, counted again by a script for the
  opened and saved places.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
Git® is a trademark of its owner.
