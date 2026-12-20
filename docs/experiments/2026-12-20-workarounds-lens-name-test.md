---
title: A two-round name test picked "bypass code"
doc_type: experiment
status: historical
area: naming
id: 2026-12-20-workarounds-lens-name-test
date: 2026-12-20
subjects:
  - Workarounds lens
  - marketer
method: five-second-test
metrics:
  names_tested: 5
  readers_per_name_round_1: 2
  readers_round_2: 4
  correct_readings_winner_round_1: 2
  cheap_score_placeholder: 3
  cheap_score_winner: 2
  best_fit_votes_winner: 2
  best_fit_votes_runner_up: 1
  never_ship_votes_winner: 1
  never_ship_votes_dropped: 3
verdict: adopted
links:
  - docs/experiments/2026-12-19-rail-tab-names-five-second-test.md
  - commit 7d444c129a (integration branch for the lens, not yet on main)
  - docs/specs/2026-12-19-weeds-lens.md
environment:
  cpu_cores: none
  performance_cores: none
  memory_gb: none
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: none
  os: none
  node: none
  pnpm: none
  rustc: none
  models: "lead: opus unrecorded; readers: sonnet default"
  ci_runner: none
  base_commit: none
---

# A two-round name test picked "bypass code"

## Question

Which Korean name tells a reader at a glance what the workarounds lens
counts, without sounding cheap in a paid tool? After two pre-registered
rounds: "bypass code" (English label unchanged). In round 1 three names tied
at 2 of 2 correct readings each; in round 2 "bypass code" took 2 of 4
best-fit votes against 1 each for the other two.

## Why it mattered

The lens counts code that patches, defers or hides a problem instead of
fixing its cause. Its placeholder Korean name, glossed "patch-up job", read
as cheap to the owner, and had to change before release.

Each Korean name appears by its English gloss, per the repository's language
rule; the English label readers saw beside it is in quotes.

| Id | Korean name, glossed | English label shown |
|---|---|---|
| A | patch-up job (the placeholder) | "Workarounds" |
| B | makeshift measure (the marketer's pick) | "Stopgaps" |
| C | problems put off | "Put-off problems" |
| D | bypass code | "Workarounds" |
| E | problems covered over | "Papered over" |

The marketer had already dropped one English candidate because the word is a
registered trademark.

## Method

Both rounds were written down before any of their readings.

**Round 1.** Each name went to 2 fresh general-purpose agents with no files
or tools, each seeing one name as the View-menu row and a map chip with a
count. Each said what it counts, when they would open it, whether the number
should go down, and scored blame and "cheap or unprofessional" from 1 to 5.
A correct reading names code that patches, defers or hides a problem; bugs,
tasks or TODOs in general is wrong. Pick rule: most correct readings and
"down" answers, then lower cheap, then lower blame; any blame of 4 or more
drops a name.

**Round 2,** added after round 1 tied and before any of its readings. 4 fresh
readers saw the one-sentence definition and names B, D and E, order rotated
per reader, and picked the best fit, the most professional name for a paid
tool, and any they would never ship. Pick rule: most best-fit votes, then
most professional, then the marketer's pick; 2 never-ship votes drop a name.

Environment: the readers ran with Claude Sonnet, effort and version not
recorded, without the repository, so the machine keys and the commit say
`none`. The lead's effort was not recorded either.

## Results

**Round 1** (2 readers per name):

| Id | Correct | "Down" | Blame | Cheap |
|---|---|---|---|---|
| A | 2/2 | 2/2 | 2, 2 | 3, 3 |
| B | 2/2 | 2/2 | 2, 2 | 2, 2 |
| C | 1/2 | 2/2 | 2, 3 | 2, 2 |
| D | 2/2 | 2/2 | 2, 2 | 2, 2 |
| E | 2/2 | 2/2 | 2, 2 | 2, 2 |

A was read correctly but scored cheapest, 3 from both readers against 2 for
every other name. One C reader took it for TODOs in general. B, D and E tied
on every criterion, and the rule had no step past blame. In free text both B
readers found it slightly scolding, both D readers neutral, and one E reader
heard a nuance of hiding.

**Round 2** (4 readers):

| Id | Best fit | Most professional | Would never ship |
|---|---|---|---|
| B | 1 | 2 | 0 |
| D | 2 | 2 | 1 |
| E | 1 | 0 | 3 |

E is out: its 3 never-ship readers said it names the problem rather than the
code, reads as blame, and translates awkwardly as an idiom. D's one dissent
said it brands legitimate workarounds, such as one around an external bug,
as problems. D won on best fit alone, so no tie-break was needed.

## What we changed

The lens's Korean name became "bypass code" (commit 7d444c129a on the lens's
integration branch). Its English label stays Workarounds, so the W shortcut
and the `lens=workarounds` link parameter keep matching the name.

## What it does not show

- **The readers were language models, not the people who use Atlas.**
- **Thin evidence:** 2 readers per name, then 4. One vote decided round 2.
- **The tie-break was added after round 1 was seen,** though before round 2's
  readings. Round 2 also changed the task: it showed a definition and three
  names side by side, where round 1 showed one name alone.
- **Believed, not shown:** A and D share an English label, so A's cheap
  score points at the Korean word.
- **Japanese and Chinese names were not tested.**
- D's dissent is unanswered: whether people read "bypass code" as blame for
  legitimate workarounds was not measured.

## Sources

- The pre-registration, written before round 1, with round 2's design added
  before any round-2 reading.
- The round-1 results file: the scored table and the free-text notes.
- The lead session's transcript for round 2's tallies and never-ship reasons.
- The lead's facts: the owner's view and the trademark drop.
- Commit 7d444c129a. Method as in
  [the rail-tab name test](2026-12-19-rail-tab-names-five-second-test.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-20): a first-contact retest with 24 readers kept the name and found the "+3" change unclear [newer post](2026-12-20-workarounds-name-first-contact-retest.md).
