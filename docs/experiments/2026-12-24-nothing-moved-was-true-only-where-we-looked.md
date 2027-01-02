---
title: Two comparisons of old and new code found no difference, and both times there was one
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

# Two comparisons of old and new code found no difference, and both times there was one

## In short

We made two pieces of code faster and compared each with its old version. Both times we found no difference and said
so, and both times that was wrong. Our app draws the contents of a folder as a map. One comparison covered 59,842
places on such maps, none of them in a folder that had just been opened. In another folder, looked at right after
opening, 247 of 390 items had moved. The other comparison covered 2,400 file names, none of the odd kind that the new
code got wrong.

Both faults were repaired before a release. We looked at these two because they had failed, so we do not know how
often such claims are wrong.

## Why we asked

"Same answers, only faster" is the sentence that gets a change through with a light review. If it is false, a person
sees a map that has moved, or text that should have stayed hidden.

Ontology Atlas, a desktop app in which people and AI agents keep one map of a codebase, had one change of each kind.
One made it faster to save a map. The other made it faster to decide which text must not be shown.

## How we tested

Each comparison had run the old and the new code on made-up input and counted the answers that differed. We went back
to the record of the working session and read three things: what each comparison had covered, how the error came out,
and what the second comparison did differently.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 64 GB), macOS 27.3, shared with other work. We did not sample
the load, since these comparisons count answers and not time. The old version of the map code is commit f3ddaa6636.

## What we found

### The map was compared after saving, never after opening

The app works out where each item stands on the map. The change made that faster when a map is saved. With 100
projects that each got a new area, it went from 623 to 90 ms.

The comparison built 60 made-up folders, opened each one and saved it three times. It noted the places only after a
save. All 59,842 were the same, and the commit (4ef32cab65) said that every place was the one the old code found.

About ten minutes later a test about names failed on a folder of 30 projects. We opened that folder with the old and
the new code and compared where its 390 items stood. All of them should have been where they were before, and 247 had
moved.

The data shows the cause, which was a tie. When two places cost the same, the code takes the first, and the change had
altered which one came first.

### The hidden text was compared without the odd names

The app does not show text that came from a secret file, even after someone moved that text to another file. To know
where a text came from, it follows renames through the Git® history. A faster way of doing so gave the same answers as
the old way for 2,400 file names, from six made-up histories and four stretches of our own.

A reviewer suspected a gap just by reading the code. Git can report a file name and then not find it when the name is
handed back. That happens, for example, where macOS joins a letter and its accent that the name keeps apart. Git then
says nothing, and the new code took that for "no secret". The agent that had written the change then generated
histories at random, and 22 names came out that the old code hid and the new code showed.

### The second comparison of each

The last column counts places that had moved, or names that the old code hid and the new code showed:

| Comparison | What was compared | Worse than the old code |
|---|---|---|
| Map, first | 59,842 places, all after a save | 0 |
| Map, after the repair | 314,649 places, 113,284 of them just opened | 0 |
| Hidden text, first | 2,400 names | 0 |
| Hidden text, 400 random histories | 2,884 names | 22 |
| Hidden text, after the repair, 4,000 new histories | 28,843 names | 0 |

After the repair, the new code for hidden text is stricter than the old in places: it hid 82 more names. On the map,
the largest difference left was about 0.00000000002 map units, which is rounding.

## What we changed

- 36521e3a0d brings back the old order of places that cost the same, and adds a test for the tie. Its message says
  that the earlier one was wrong.
- 6c3812357a sends two odd cases through the old, slow way: a name that Git does not find again, and a history of
  which some text is missing from the computer. A small fixed set of histories now compares both ways in a test.
- e332308b35 corrects the note that claimed 2,400 equal answers.

We made no general rule. From these two cases we believe that a claim of "nothing changed" should say:

1. Every way into the code. Here they were opening and saving.
2. How many cases each way got. A line "opened: 0" would have shown the gap.
3. What happens in a tie. Any code that takes the best of several has ties, and then order decides.
4. Which sizes were tried, on both sides of a limit and not only small ones.
5. Which ugly input was tried, such as odd names and missing data. Random input reached what six made-up histories did
   not.

## What this does not show

- The new versions are not shown to be right. They match the old ones on this input, and an old mistake stays.
- Other differences may remain. Random folders and histories hold only what our generator makes, and the agent that
  wrote the change also wrote the generator.
- We do not know how often such claims are wrong. We looked at two because they had failed.
- We did not try whether the first map comparison would have caught the fault if it had also noted the opened folders.
  Its largest folder had 14 projects, and the one that failed had 30.

## Details

The second map comparison also used larger folders, with up to 41 projects in the random ones and 1,000 in the regular
ones.

## Sources

- The messages of commits 4ef32cab65, 36521e3a0d, 44c1253605, 6c3812357a and e332308b35.
- The record of the working session: both comparison programs with their output, the reviewer's report, and the
  failing test with its time. It is not public.
- The saved output of the map comparisons. A script counted the opened and the saved places in it again.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

Text CC BY 4.0; code MIT.
Git® is a trademark of its owner.

Reworded (2027-01-02): the first version is in the repository's history.
