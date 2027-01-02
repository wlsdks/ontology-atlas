---
title: "A short note kept what the ticket lost"
doc_type: experiment
status: historical
area: agents
id: 2027-01-02-a-short-note-kept-what-the-ticket-lost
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

# A short note kept what the ticket lost

## Question

What does an agent lose when it continues another agent's half-finished work,
depending on what it is handed? In a pilot of ten runs, receivers given a ticket
and the Git® history kept 3 of 8 decisions a person had said only in talk. With
the stopping agent's note of about 1 KB, alone or added, or the whole
conversation, they kept 8 of 8. One run per arm and task shows a direction, not
a winner.

## Why it mattered

One agent may have to finish what another left halfway. Our tickets record the
request at the start, but decisions only as they close.

## Method

**Part 1, no agent run.** From this repository's 44 closed tickets a script drew
20, holding 46 lines under "Decided". The lead agent rated whether each could be
learned at 80% of the ticket's time: yes 1, partly 0.5, no 0. The marks fixed
beforehand: basics at half time in at least 95% of tickets, a sign of progress
at half time in 80%, and 70% of decisions.

**Part 2, the pilot.** Two tasks of six steps in public MIT repositories: a tag
query package in memos (Go, `f0345a0`) and duration helpers in hono (TypeScript,
`120a571`). After step 1 the person's message added decisions. A source agent
stopped after step 3 and was asked for a note of at most 200 words. Eight
receivers continued from copies of its checkout:

- **Ticket and Git:** the request and the commit list.
- **Note:** the stopping agent's last answer.
- **Whole:** the conversation.
- **Mixed:** the first two.

Hidden tests graded nine points per run: steps 4 to 6, two decisions the code
already showed, and four said only in talk. Beforehand, a right solution scored
9 and one that ignored the decisions 3. After run two, one refused test command
was allowed.

**Environment:** Claude Code 2.1.358, `--safe-mode`, default effort, a 20-minute
guard, a person's own plan with permission for ten runs; one Mac, 2027-01-02.
Load was not sampled.

## Results

**Part 1: neither source passed.** Ticket and Git carried 23 of 46 (50%): 19
yes, 8 partly, 19 no. The ticket alone carried 3.5 (~8%). Basics were in all 44;
progress showed in 33 (75%) with Git and 24 (55%) without.

**Part 2.** All eight finished steps 4 to 6 and kept both visible decisions.

| Arm (memos and hono) | KB handed over | Talk decisions kept | Thousand tokens | USD, both |
|---|---|---|---|---|
| Ticket and Git | 2.0 and 2.0 | 2 and 1 of 4 | 215 and 282 | 0.45 |
| Note | 1.3 and 1.2 | 4 and 4 | 480 and 236 | 0.50 |
| Whole | 82.8 and 34.7 | 4 and 4 | 466 and 448 | 0.71 |
| Mixed | 3.3 and 3.2 | 4 and 4 | 213 and 276 | 0.49 |

Tokens add cache reads and writes, input and output. All ten runs cost 2.87 USD
by the tool's list-price estimate.

- **The missing text is the cause: shown for these runs.** Only the ticket
  lacked the decisions; its receivers kept three by their own choice.
- **Five were lost:** writing operators in lower case; taking out nested tags
  with their parent; always rounding down; sorting texts that are no duration
  last; capping a sum at the longest `setTimeout` delay.
- **Most of the loss was visible.** Both ticket agents' last answers listed what
  the ticket left open and how they chose: plainly for nested tags, rounding and
  sorting; for the sum, another limit; for the operators' case, nothing.
- **Mixed at most half the tokens of whole: not met.** It used 489 against 914
  thousand (54%): 46% in memos, 62% in hono. The mark was set for a later run.
- **Size handed over did not decide tokens: likely.** In memos the note run made
  16 model calls and the whole-conversation run 8.
- **One run was cut.** The whole-conversation receiver in hono started a test
  that did not end and was refused the command to stop it. It committed and
  reported, but the guard killed it at 1,200 seconds. We count it as failed; its
  commits scored 9 of 9.
- **Seconds are not comparable:** 68 to 1,200, some mostly waiting for tests.

## What we changed

Nothing yet. A proposal, not a decision: have the agent write a short note of
the person's decisions while it works or as it stops, rather than hand on the
whole conversation.

## What it does not show

- One run per arm and task, one model, two small library tasks; the arms with 8
  of 8 cannot be told apart.
- The decisions were kept out of the ticket on purpose, and a real one may also
  hold findings. Its makers ran the trial.
- The sources were told to write a note and name decisions; an agent cut off by
  a usage limit writes none.
- Part 1 had one reader; its files keep no reasons, and only a total for the
  ticket alone. A decision made after the cut counts as lost: 50% is a floor.
- The machine's language setting reached the runs; the notes are Korean.

This holds while tickets list decisions only at their close. To recheck, stop an
agent midway and look for the person's decisions in its open ticket.

## Sources

- Part 1: criteria, ratings, and the measuring script, rerun for this post on
  the 44 tickets; it drew the same 20.
- Part 2: criteria, prompts, hidden tests, and each run's events, figures and
  input. The raw files are not in the repository.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.
