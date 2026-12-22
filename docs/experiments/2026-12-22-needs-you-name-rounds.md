---
title: The name that won 24 of 48 votes did not ship
doc_type: experiment
status: historical
area: naming
id: 2026-12-22-needs-you-name-rounds
date: 2026-12-22
subjects:
  - app rail
  - Needs input
  - Needs you
  - Review
  - user-facing vocabulary gate
  - content-designer
method: five-second-test
metrics:
  names_tested: 25
  readers: 470
  rounds: 4
  best_fit_votes_cast_ko: 48
  best_fit_votes_winner: 24
  best_fit_votes_runner_up: 13
  best_fit_votes_cast_en: 24
  best_fit_votes_winner_en: 20
  best_fit_votes_incumbent_en: 1
  review_confusion_readers_per_name: 16
  review_confusion_winner: 16
  review_confusion_runner_up: 15
  blank_field_readers_incumbent: 8
  blank_field_incumbent: 8
verdict: adopted
links:
  - docs/experiments/2026-12-20-needs-input-rail-order-check.md
  - docs/experiments/2026-12-21-running-tile-name-test.md
  - decision 6dbe4b61
  - decision 3c3c2560
  - https://github.com/wlsdks/ontology-atlas/pull/4818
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
  models: "content-designer: opus high; readers: sonnet default"
  ci_runner: none
  base_commit: "36780881cfb614fd49532e4ba5bda5d9ad7cdb33"
---

## Question

What should the screen that gathers everything waiting for the person be
called, in place of Needs input? In English, **Needs you**: 20 of 24 votes,
against 1 for Needs input. In Korean, "needs checking" won 24 of 48 votes and
still did not ship; the runner-up, "my turn" (13 of 48), did. All 470 readers
were model runs, not people.

## Why it mattered

The owner read the tile's Korean label, a literal "input needed", in the
installed app and asked what it was.

## Method

Each reader was a fresh `claude -p --model sonnet --tools "" --setting-sources ""`
from an empty folder. Korean labels appear here as English glosses.

| Round | Runs | Languages | What the readers did |
|---|---|---|---|
| 1 | 126 | Korean, English, Japanese, Chinese | Read a text rail; chose the label's meaning from four options and a first click for six tasks |
| 2 | 168 | the same four | 120 chose a bare label's meaning; 48 voted for the most natural and the oddest name |
| 3 | 68 | Korean | A person's card replaced the tool's own system prompt; 56 answered open questions, 12 voted |
| 4 | 108 | Korean, English | Matching cards, new Korean candidates; 72 open answers, 36 votes |

The cards were a developer who has never used an AI agent and an office
worker. Rounds 2 to 4, and their rules, were added after seeing earlier
results, which gives a favourite more chances to win. Round 4's rule: a Korean
challenger replaces "my turn" if its best-minus-worst score leads by 4 of 24.

Environment: one Mac, versions read later that day; load, exact Sonnet version
and cost not recorded.

## Results

**Rounds 1 and 2 hit a ceiling.** In round 1 every label but the Korean
"to-do" met the bars, "input needed" included. In round 2 all 120 bare-label
readers chose "someone waits for me". Seven of those answers named an AI, an
agent or Claude, which that prompt never mentioned: the tool's own system
prompt, the likely source, had leaked the setting.

**Labels separated only under a person's card, with open questions.** Both
changed at once, so the runs cannot say which did it.

| Korean label | Main misreading | Named Review as confusing |
|---|---|---|
| Input needed (old) | An empty field or typing, 8 of 8 | 6 of 8 |
| Needs checking | Perhaps an error or a notice, 7 of 16 | 16 of 16 |
| My turn | A queue ticket or a game, 11 of 16 | 15 of 16 |

**The Korean winner flipped with the candidate set.** Best / worst votes:

| Vote | Needs checking | My turn |
|---|---|---|
| Round 2, 12 votes, 8 names | 4 / 0 | 7 / 0 |
| Round 3, 12 votes, 7 names | 6 / 0 | 6 / 1 |
| Round 4, 24 votes, 6 names | 14 / 0 | 0 / 0 (15 second places) |

Between rounds 3 and 4 only the candidates changed; between 2 and 3 the prompt
did too.

**English was steadier.** Needs you took 12 of 12 best votes in round 2 and 8
of 12 in round 4; Needs input took 0 and 1, and 9 of 24 worst votes. In round
1, 0 of 6 readers opened Needs input to decide on a proposed memory note, and
6 of 6 opened Needs you.

## What we changed

- **English reads Needs you.** Japanese and Chinese read "waiting for a check"
  and "waiting for you to decide" (decision 6dbe4b61).
- **Korean reads "my turn", against round 4's own rule.** A vocabulary gate
  from 2026-12-20 (pull request 4818) bans "needs checking" as a label because
  it blurs with review. The rounds never checked their candidates against it,
  though 16 of 16 open answers had raised the same confusion.
- **The title bar keeps its sentence saying what waits**, since neither label
  settled the doubt about Review.

Next time, check candidates against the gate before any reader runs, and
replace the tool's system prompt from round 1.

## What it does not show

- No person but the owner has read these names. Repeated runs of one model are
  not independent people; the counts compare labels, not failure rates.
- "My turn" is no clear winner: it lost the last vote and raised the Review
  doubt almost as often.
- The cards did not fully hide the setting. The developer's card itself says
  "AI agent"; 50 of 104 Korean open answers named an AI or an agent, 47 of them
  under that card.
- Asking what was odd, with Review in the same menu, invites that complaint.
- Japanese and Chinese had 12 votes each and no card; the Chinese lead was
  7 to 5.

## Sources

- The 470 raw answers, run scripts and rule file, in the session's working
  folder, not kept; counts were rechecked against them.
- The content-designer's notes, same place. They split round 2 as 96 and 72;
  the raw file holds 120 and 48, used here.
- Decisions 6dbe4b61 and 3c3c2560; the gate's change, pull request 4818.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
