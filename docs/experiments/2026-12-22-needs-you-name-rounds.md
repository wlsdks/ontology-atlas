---
title: A label won 24 of 48 votes from AI readers, but our own word rules had already banned it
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

# A label won 24 of 48 votes from AI readers, but our own word rules had already banned it

## In short

We needed a new name for the screen of our app that gathers everything waiting for the person, called "Needs input"
until then. We let AI readers choose, in four rounds of tests. English was clear: "Needs you" took 20 of 24 votes and
the old name 1. In Korean, a label meaning "needs checking" won with 24 of 48 votes, and only afterwards did we notice
that our own word rules forbid it. We shipped the runner-up, "my turn", which had 13.

Next time the candidates go through the word rules before any reader sees them. All 470 readers were runs of one
model, so the votes do not say what people would choose.

## Why we asked

The maintainer read a Korean label in the side menu of our installed app, a literal "input needed", and asked what it
was. It leads to the one screen that shows when an AI agent waits for an answer or proposes something. The app,
Ontology Atlas, runs on the desktop and lets people and agents keep one map of a codebase.

## How we tested

Each reader was a new run of Claude Sonnet that knew nothing about the app: no tools, no settings, started in an empty
folder. The Korean labels appear here as English translations. We tried 25 names in four rounds:

| Round | Runs | Languages | What the readers did |
|---|---|---|---|
| 1 | 126 | Korean, English, Japanese, Chinese | Read the side menu as text, chose the label's meaning from four options, and said where they would click first for six tasks |
| 2 | 168 | The same four | 120 chose the meaning of a label shown alone; 48 voted for the most natural and the oddest name |
| 3 | 68 | Korean | Answered as a person we described: 56 to open questions, 12 with a vote |
| 4 | 108 | Korean, English | The same, with new Korean candidates: 72 to open questions, 36 with a vote |

The persons were a developer who has never used an AI agent and an office worker. In rounds 3 and 4 that description
replaced the system prompt that the command-line tool sends by itself.

We added rounds 2 to 4, and their rules, after seeing earlier results, and that gives a favourite more chances to win.
The rule for round 4 was that a new Korean candidate replaces "my turn" if its score, best votes minus worst votes,
leads by 4 of 24.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.3, Claude Code (`claude -p --model sonnet`). The versions were
read later that day. Other posts of the same day name an M5 Pro with an older macOS, and our record does not say
whether that was a second computer. The load, the exact Sonnet version and the cost were not recorded.

## What we found

### The Korean winner changed with the other names on the list

"Needs checking" led by 14 in the last round, well over the 4 that our rule asked for. In the two rounds before it,
"my turn" had been ahead and then almost level. Each cell gives the votes for best name, then those for worst. Added
up, "needs checking" has 24 of the 48 best votes and "my turn" 13:

| Best votes / worst votes | Needs checking | My turn |
|---|---|---|
| Round 2: 12 votes, 8 names | 4 / 0 | 7 / 0 |
| Round 3: 12 votes, 7 names | 6 / 0 | 6 / 1 |
| Round 4: 24 votes, 6 names | 14 / 0 | 0 / 0, and 15 second places |

Between rounds 3 and 4 only the candidates changed. Between rounds 2 and 3 the prompt changed as well.

### What readers took the labels for

All 8 readers of the old label, "input needed", thought of an empty field or of typing when they were asked openly,
while the screen holds whatever waits for the person. The two new ones were misread too, and both were confused with
Review, another page of the app. The figures count readers, of the 8 or 16 who were asked about a label:

| Korean label | Most common misreading | Named Review as confusing |
|---|---|---|
| Input needed (old) | An empty field or typing, 8 of 8 | 6 of 8 |
| Needs checking | Perhaps an error or a notice, 7 of 16 | 16 of 16 |
| My turn | A queue ticket or a game, 11 of 16 | 15 of 16 |

Rounds 1 and 2 had shown almost none of this. In round 1 every label except a Korean "to-do" passed the marks we had
set, "input needed" among them. In round 2 all 120 readers of a label shown alone chose the meaning "someone waits for
me". Seven of them named an AI, an agent or Claude, which our prompt never mentioned. The likely source is the tool's
own system prompt.

The labels came apart only when the readers answered as a described person and in their own words. Both changes came
in the same round, so we cannot say which of them did it.

### English was steadier

"Needs you" took 12 of 12 best votes in round 2 and 8 of 12 in round 4. "Needs input" took 0 and 1, and 9 of 24 worst
votes. The task in round 1 shows the difference: asked where they would decide on a note that an agent wants to
remember, 0 of 6 readers opened "Needs input" and 6 of 6 opened "Needs you".

## What we changed

The English label is now "Needs you". The Japanese label now means "waiting for a check" and the Chinese one "waiting
for you to decide" (decision 6dbe4b61).

The Korean label is "my turn", against the rule of round 4. An automated check of the app's words, in force since
2026-12-20 (pull request 4818), bans "needs checking" as a label because it blurs with review. We had never held our
candidates against it. The readers had warned us too: 16 of 16 open answers named the same confusion.

The screen also keeps the sentence in its title bar that says what waits, since neither Korean label settled the doubt
about Review. In the next test of names we will replace the tool's system prompt from the first round.

## What this does not show

- The votes do not show what people think. The maintainer is the only person who has read these names. Repeated runs
  of one model are not independent people, so the counts compare labels and are no failure rates.
- "My turn" is no clear winner. It lost the last vote and raised the doubt about Review almost as often as the winner
  did.
- The readers did not answer without a hint. The developer's description itself says "AI agent". Of 104 open answers
  in Korean, 50 named an AI or an agent, and 47 of those came from readers with that description.
- The confusion with Review may be weaker than it looks. We asked what was odd and showed Review in the same menu,
  which invites that answer.
- Which label is best in Japanese and Chinese stays open. Each language had only 12 votes and no described person, and
  the lead in Chinese was 7 to 5.

## Sources

- The 470 raw answers, the scripts and the file of rules. They lay in the session's working folder and were not kept.
  Before that, we checked the counts against them.
- The notes of the agent that chooses the app's words, from the same folder. They split round 2 into 96 and 72 runs.
  The raw file holds 120 and 48, which we used here.
- Decisions 6dbe4b61 and 3c3c2560, and pull request 4818 for the check of words.
- Two earlier tests of these labels: [the order in the side menu](2026-12-20-needs-input-rail-order-check.md) and
  [the name of the page with running agents](2026-12-21-running-tile-name-test.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
