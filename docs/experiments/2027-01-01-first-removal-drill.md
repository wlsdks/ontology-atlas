---
title: "First removal drill: 2 of 12 places could be forgotten unseen"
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

# First removal drill: 2 of 12 places could be forgotten unseen

## Question

When a feature is taken out, how much could stay behind with every check green, and did the day's repairs make that
less? For one feature drawn by lot, 2 of 12 places (17%), under the limit of 30% set beforehand. That the repairs
lowered it is not shown: an older removal, run again after them, went only from 7 silent places of 12 to 6 (50%),
above the limit.

## Why it mattered

[An earlier trial](2027-01-01-adding-and-taking-out-real-features.md) found that checks missed many leftovers. Two
repairs followed the same day. The check for words no code reads became stricter, and the list of tasks on the Work
screen got a **seat**: a fixed place where a feature plugs in.

## Method

- **The drill.** `pnpm removal:drill` puts each file that a removal edited back alone in a temporary copy, then runs
  the type check, dead-code check, lint, contract tests and related tests. A place is one file, or one group of words
  in four languages. If no check names it, it is **silent**: an agent could forget it and nobody would know.
  Documents, Rust and browser tests are not judged.
- **The feature.** `--pick` drew from 955 feature commits of the last 30 days. We used the first of three draws, `4c13864d13`:
  the search palette lists the app's screens, and offers the agent when nothing matches.
- **The removals.** Two agents, A and B, got the same brief and did not see each other. Only B's removal went through
  the drill, once. We compared A with B by reading the diffs.
- **The replay.** The drill also ran twice on an older hand-made removal, "recent work" on the New task page.

**Environment.** Agents ran Claude Sonnet 5.6, the lead Claude Opus 5.6. Load was read about a minute into the drill;
sessions and worktrees were counted while writing.

## Results

**The drawn feature: 2 of 12 silent.** Shown. B edited 21 places (82 hunks) and deleted 3 files whole. Of the 21, 12
were judged, 8 were documents or browser tests, and 1 differed only in comments. The drill took 257 s. The silent two:

- A callback that a hook still returns and nobody reads.
- A file of measured test durations, which its own command writes again. The drill now skips such files. Counted that
  way, this run gives 1 of 11 (9%): a recount, not a new run.

**The older removal: no change, then one place fewer.** The same patch each time:

| "Recent work" | Silent, of the same 12 places |
|---|---|
| By hand, before the repairs | 7 (58%) |
| The drill at `455df7eb17`, after them | 7 (58%), the same seven |
| The drill at `3bfe00d9b3` and its own repair, with the later word check | 6 (50%) |

- The first replay took 398 s. Its copy lacked the built Rust program, so 428 findings failed from the start and could
  not name a place. The second took 394 s with the program in place and none failing: the other six stayed silent, so
  they were not due to that.
- Of the six left, three are the staged pictures of the website and three are screens of Work.
- One silent place held five words. Shown: another file builds a name from `start.${choice}`, which excused every word
  under `start`. The word check now reads what `choice` can be and names all five.

**The earlier 44% is on another scale.** That trial counted 15 of 25 places silent over two removals, or 11 (44%)
without three tests not run and one comment, still divided by 25. Divided by the remaining 21, it is 52%. The drill
divides by judged places and runs more checks.

**Two agents agreed on 29 of 33 files.** Shown. One agent alone touched the other 4 (12%); the limit was a third. They
took the same things out of the product code, and differ in names, comments and rewritten tests.

| | A | B |
|---|---|---|
| Time | 502 s | 386 s |
| Tokens | 221,294 | 240,384 |
| Tool calls | 40 | 42 |
| Files changed | 32 | 30 |
| Missed, found by the other | 1 document | 2 documents, 1 browser test |

The drill can judge none of the four misses. The missed browser test types into the removed rows, so it would likely
fail; nobody ran it. Both agents ended with types, dead code and 2,765 contract tests green.

**The seat in Work.** Taking project folders out of the list had meant editing 15 existing files. It now means
deleting two folders and one line, the guide's mentions aside. The drawn feature is not in that list, so the seat
cannot explain its result.

## What we changed

- The word check reads the possible values of a built name (`3bfe00d9b3`). It also named 18 more words that no screen
  can show; they are gone in four languages.
- The drill puts the built Rust program in its copy and skips measured data.

`pnpm removal:drill` on the next removal shows whether this still holds.

## What it does not show

- **That the repairs caused the drop.** The drawn feature is another one, in another part of the app, and the counting
  changed.
- One drawn feature, one drill run, no variance. One more silent place would make it 25%.
- **What both agents missed.** They shared a model and a brief, so perhaps a blind spot. Nobody tried either removal in
  the app.
- We built the drill, the repairs and the limit ourselves.

## Sources

- Local files: `drill-b.txt`, `drill-a.patch`, `drill-b.patch`, `t3.patch`, and the hand-made logs `s2.txt` and
  `s3.txt`.
- The lead's transcript: the draw, the replay, agent times and tokens, the load.
- Commits `45a997360d` (first word check), `3d7c3dfa87` (the seat), `455df7eb17` (the drill) and `3bfe00d9b3`.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
