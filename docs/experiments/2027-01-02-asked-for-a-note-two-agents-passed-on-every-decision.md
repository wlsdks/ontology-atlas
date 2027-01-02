---
title: "Asked for a note, two stopped agents passed on every spoken decision"
doc_type: experiment
status: historical
area: agents
id: 2027-01-02-asked-for-a-note-two-agents-passed-on-every-decision
date: 2027-01-02
subjects:
  - handover between agents
  - tickets
  - Claude Code
method: trial
metrics:
  runs: 10
  arms: 4
  tasks: 2
  tickets_rated: 20
  ticket_decisions_rated: 46
  decisions_recovered_ticket_git_pct: 50
  decisions_recovered_ticket_alone_pct: 8
  talk_decisions_per_arm: 8
  talk_decisions_kept_ticket_git: 3
  talk_decisions_kept_note: 8
  talk_decisions_kept_whole: 8
  talk_decisions_kept_mixed: 8
  tokens_k_ticket_git: 497
  tokens_k_note: 715
  tokens_k_whole: 914
  tokens_k_mixed: 489
  cost_usd: 2.87
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: none
  rustc: none
  models: "trial-agents: claude-sonnet-5-6 default"
  ci_runner: none
  base_commit: none
links:
  - docs/specs/2026-12-28-tickets-agents-write.md
---

# Asked for a note, two stopped agents passed on every spoken decision

## Question

What does an agent lose when it continues another agent's half-finished work,
depending on what it is handed? In ten runs, receivers given the request and the
Git® history kept 3 of 8 decisions a person had said only in talk. With the
stopping agent's note of about 1 KB, alone or added, or with the whole
conversation, they kept 8 of 8.

The set-up helped the note: the person gave the decisions as one labelled list,
they were kept out of the ticket on purpose, and the note was asked to name what
was decided. One run per arm and task shows a direction.

## Why it mattered

Our tickets record decisions only as they close, and another agent may take
over before that.

## Method

**Part 1, no agent run.** From this repository's 44 closed tickets a script drew
20, holding 46 lines under "Decided". The lead agent rated whether each could be
learned at 80% of the ticket's time: yes 1, partly 0.5, no 0. Marks: basics at
half time in at least 95% of tickets, a sign of progress then in 80%, and 70% of
decisions. The first was set after all 44 were seen to have the basics. The
script was repaired after its first run: it had counted other sessions' commits.

**Part 2, the pilot.** Two tasks of six steps in public MIT repositories: a tag
query package in memos (Go, `f0345a0`) and duration helpers in hono (TypeScript,
`120a571`). One source agent per task heard the decisions after step 1, stopped
after step 3 and was asked for a note of at most 200 words. Eight receivers
continued from copies of its checkout.

**Ticket and Git** gave the request and the commit list, **Note** the stopping
agent's last answer, **Whole** the conversation, **Mixed** the first two.

Hidden tests graded nine points per run: steps 4 to 6, two decisions the code
already showed, and four said only in talk. Beforehand, a right solution scored
9 and one that ignored the decisions 3. After run two, one refused test command
was allowed.

**Environment:** Claude Code 2.1.358, `--safe-mode`, default effort, a 20-minute
guard; at most ten runs; one Mac, 2027-01-02. The two tasks ran side by side; load
was not sampled.

## Results

**Part 1: neither source passed.** Ticket and Git carried 23 of 46 (50%). The ticket alone carried 3.5 (~8%). Basics were in all 44;
progress showed in 33 (75%) with Git and 24 (55%) without.

**Part 2.** All eight finished steps 4 to 6 and kept both visible decisions.

| Arm (memos and hono) | KB handed over | Talk decisions kept | Thousand tokens | USD, both |
|---|---|---|---|---|
| Ticket and Git | 2.0 and 2.0 | 2 and 1 of 4 | 215 and 282 | 0.45 |
| Note | 1.3 and 1.2 | 4 and 4 | 480 and 236 | 0.50 |
| Whole | 82.8 and 34.7 | 4 and 4 (cut) | 466 and 448 (cut) | 0.71 |
| Mixed | 3.3 and 3.2 | 4 and 4 | 213 and 276 | 0.49 |

Tokens include cache. All ten runs cost 2.87 USD, the tool's estimate at list
prices, not a bill.

- **The missing text is the cause: shown for these runs.** The ticket's receivers
  kept three decisions by choice or from the code.
- **Five were lost:** writing operators in lower case; taking out nested tags
  with their parent; always rounding down; sorting texts that are no duration
  last; capping a sum at the longest `setTimeout` delay.
- **Most of the loss was visible:** the receivers' last answers named their own
  choice for four of the five, but not for the operators' case.
- **Mixed at most half the tokens of whole,** a mark for a later run, was not
  met: 489 against 914 thousand (54%).
- **One run was cut** by the guard at 1,200 seconds: a test it had started did
  not end. We count it as failed; its commits scored 9 of 9.

## What we changed

Nothing yet. A proposal, not a decision: have the agent write the person's
decisions down as it works or stops.

## What it does not show

- The eight decisions rest on two sources and two notes: one model, two small
  library tasks. The arms with 8 of 8 cannot be told apart.
- Its makers also wrote the tasks, decisions and tests.
- An agent cut off by a usage limit writes no note.
- Part 1 had one reader, who saw cut texts: findings to 260 characters, commit
  messages to 520, the last 14 commits. Decisions made after the 80% point count
  as lost, so 50% is a floor.
- The machine's language setting reached the runs; the notes are Korean.

This holds while tickets list decisions only at their close. To recheck, stop an
agent midway and read its open ticket.

## Sources

Part 1: criteria, ratings and the measuring script, rerun for this post. Part 2:
criteria, prompts, hidden tests, and each run's events, figures and input. None
is in the repository.

Written and reviewed by AI agents; the maintainer saw a summary and agreed to
publish.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.

Follow-up (2027-01-02): does a ticket keep decisions written into it as they are said? [newer post](2027-01-02-decisions-written-as-they-were-said-reached-the-next-agent.md).
