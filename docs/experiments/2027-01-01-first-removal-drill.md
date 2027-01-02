---
title: "In one feature removal our checks missed 2 of 12 leftovers, in another 6 of 12"
doc_type: experiment
status: historical
area: product
id: 2027-01-01-first-removal-drill
date: 2027-01-01
subjects:
  - feature removal
  - removal drill
  - search palette
method: trial
metrics:
  put_back_places: 12
  put_back_places_silent: 2
  replay_put_back_places: 12
  replay_put_back_places_silent: 7
  silent_share_limit: 0.3
  drill_wall_s: 257
  replay_drill_wall_s: 398
  replay_again_put_back_places_silent: 6
  replay_again_drill_wall_s: 394
  removal_files_either_agent: 33
  removal_files_one_agent_only: 4
  removal_minutes_agent_a: 8.4
  removal_minutes_agent_b: 6.4
  tokens_k_agent_a: 221
  tokens_k_agent_b: 240
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 15.68
  load_avg_1m_max: none
  concurrent_agent_sessions: 6
  worktrees: 14
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.101.0 (4fe83d837 2026-12-22)"
  models: "lead: opus high; implementer: sonnet medium"
  ci_runner: none
  base_commit: "455df7eb17"
links:
  - docs/experiments/2027-01-01-adding-and-taking-out-real-features.md
  - docs/ideas/take-one-feature-out.md
  - docs/architecture/small-features.md
  - docs/specs/2026-12-27-refit.md
---

# In one feature removal our checks missed 2 of 12 leftovers, in another 6 of 12

## In short

When an agent takes a feature out of an app, parts of it can stay behind while the checks stay green. We measured
how much could stay, and whether two repairs of the same day had made it less. For one feature drawn by lot, 2 of 12
places (17%) could have been forgotten without one of our checks failing. Our limit was 30%.

We cannot say that the repairs lowered the number. An older removal, run again after them, went only from 7 such
places of 12 to 6 (50%), above the limit. So the result is undecided. A new command counts this and can judge the
next removal. All this is one drawn feature and one run.

## Why we asked

An [earlier trial](2027-01-01-adding-and-taking-out-real-features.md) had found that the checks of our desktop app,
Ontology Atlas, miss many leftovers of a removed feature.

Two repairs followed the same day. The check for texts that no code reads became stricter. And the list of tasks on
the Work screen got a **seat**, which is a fixed place where a feature plugs in.

## How we tested

The command `pnpm removal:drill` takes a finished removal. In a temporary copy, it puts back one edited place at a
time and runs the type check, the search for unused code, the lint, the tests of the repository's own rules
(contract tests) and the tests related to the file. A place is one file, or one group of texts in four languages. If
no check fails, the place is **silent**: an agent could forget it and nobody would know. The command does not judge
documents, Rust code or browser tests.

**The drawn feature.** The command drew from 955 feature commits of the last 30 days, and we used the first of three
draws (`4c13864d13`). With this feature, the search also lists the app's screens, and it offers the agent when
nothing matches.

**The removals.** Two agents, A and B, removed it with the same instructions and did not see each other. Only the
removal by B went through the command, once. We compared A with B by reading both changes.

**The older removal.** We also ran the command twice on a removal that the earlier trial had checked by hand: the
"recent work" part of the New task page.

We had set two limits beforehand. At most 30% of the places may be silent, and the two agents may differ in at most
a third of the files.

**Environment.** Claude Sonnet 5.6 at medium effort for the agents and Claude Opus 5.6 for the main session, on one
Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1. The load, 15.68, was read about a minute into the run.
There were 6 sessions of agents and 14 working copies of the repository, counted while we wrote.

## What we found

### The drawn feature: 2 of 12 silent

Agent B edited 21 places and deleted 3 files. Of the 21, 12 could be judged. Another 8 were documents or browser
tests, and 1 differed only in comments. The two silent places were:

- A function that a shared part of the page still hands out and that nobody reads any more.
- A file of measured test times, which its own command writes again.

The command now skips files like the second. Counted that way, this run gives 1 of 11 (9%), but that is a recount
and not a new run.

### The older removal: 7, then 6

The same removal was judged three times, over the same 12 places. The table counts the silent ones:

| "Recent work" | Silent |
|---|---|
| By hand, before the two repairs | 7 (58%) |
| By the command at `455df7eb17`, after them | 7 (58%), the same seven |
| By the command at `3bfe00d9b3`, after the text check was repaired once more | 6 (50%) |

The place that the last repair caught held five texts. Another file builds the name of a text from
`start.${choice}`, and that had excused every text under `start`. The check now reads what `choice` can be, and it
names all five.

Of the six silent places that are left, three are staged pictures for the website and three are screens of Work.

### Two agents took out nearly the same things

The two agents agreed on 29 of 33 files. Each of the other 4 (12%) was touched by one agent alone, which is within
the limit of a third. In the product code they took out the same things. They differ in names, comments and
rewritten tests. The command can judge none of the 4 files that one of them missed ("Details").

## What we changed

- The check for unread texts reads the possible values of a built name (`3bfe00d9b3`). It also named 18 more texts
  that no screen can show, and they are gone in four languages.
- The command puts the built Rust program in its copy and skips measured data.

`pnpm removal:drill` on the next removal shows whether the result still holds.

## What this does not show

- It does not show that the repairs caused the lower number. The drawn feature is another one, in another part of
  the app, and the way of counting changed.
- It was one drawn feature and one run, so we know nothing about the variance. One more silent place would make it
  25%.
- Both agents may have missed the same thing, since they shared a model and instructions. Nobody tried either
  removal in the app.
- We built the command, the repairs and the limits ourselves.

## Details

**What the seat changed.** Taking the project folders out of the Work list had meant editing 15 existing files. Now
it means deleting two folders and one line, apart from mentions in the guide. The drawn feature is not in that list,
so the seat cannot explain its result.

**The two agents.** Here each file counts for itself, while a place above can hold four files, one for each
language:

| | A | B |
|---|---|---|
| Time | 502 s | 386 s |
| Tokens | 221,294 | 240,384 |
| Tool calls | 40 | 42 |
| Files changed | 32 | 30 |
| Missed, found by the other | 1 document | 2 documents, 1 browser test |

Agent B's change had 82 separate parts. The missed browser test types into the removed rows, so it would likely
fail, but nobody ran it. Both agents ended with the type check, the search for unused code and 2,765 contract tests
green.

**The runs of the command.** The run on the drawn feature took 257 s. The first run on the older removal took 398 s.
Its copy lacked the built Rust program, so 428 findings failed from the start and could not name a place. The second
took 394 s with the program in place and none failing. The other six places stayed silent there, so the missing
program was not the cause.

**The figure of the earlier trial is on another scale.** It counted 15 of 25 places silent over two removals.
Without three tests that were not run and one comment, that is 11 (44%), still divided by 25. Divided by the 21 that
remain, it is 52%. The command divides by the places it can judge, and it runs more checks.

## Sources

- Files of the trial, which are not public: `drill-b.txt`, `drill-a.patch`, `drill-b.patch`, `t3.patch`, and the
  logs made by hand, `s2.txt` and `s3.txt`.
- The transcript of the main session: the draw, the runs on the older removal, the agents' times and tokens, and the
  load. It is not public.
- Commits `45a997360d` (the first repair of the text check), `3d7c3dfa87` (the seat), `455df7eb17` (the command) and
  `3bfe00d9b3`.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2027-01-01, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
