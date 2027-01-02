---
title: "Asked for a handover note, two agents passed on all 8 decisions made only in the chat"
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

# Asked for a handover note, two agents passed on all 8 decisions made only in the chat

## In short

When a coding agent stops halfway and another goes on, what does the second lose of what was decided in the chat? In
ten runs on two small tasks, second agents with the request and the Git® history kept 3 of 8 such decisions. They
kept 8 of 8 with a note of about 1 KB that the first agent wrote as it stopped, alone or added, or with the whole
conversation. One conversation run was cut off and counts as failed.

Nothing is built yet. One run per variant and task shows only a direction. And the set-up helped the note: the
decisions came as one labelled list, and the note was asked to name them.

## Why we asked

In Ontology Atlas, our desktop app for work handed to AI agents, each piece of work can have a ticket. That is a
record in which the agent writes what was asked, what it finds on the way and what was decided. Our tickets record
decisions only as they close. Another agent may take over before that, and we did not know what it would miss.

## How we tested

**Two tasks, each handed over halfway.** Both had six steps in a public repository under the MIT licence: a small
query language for tags in memos (Go, `f0345a0`), and helpers for durations in hono (TypeScript, `120a571`). One
first agent per task did steps 1 to 3. A script sent it the person's messages, which had been written beforehand.
After step 1 they gave the person's decisions, as one labelled list. We kept these out of the ticket on purpose.
After step 3 the agent was told to stop and to write a note of at most 200 words: what is done, what was decided and
why, what is left and what was not checked.

Eight second agents then finished the work, four per task, each in its own copy of the first agent's working folder.
They differed in the text they were given:

| Variant | What the second agent was given |
|---|---|
| Request and commits | The request, as an open ticket holds it, and the list of commits |
| Note | Only the note of the first agent |
| Conversation | The whole conversation with the first agent |
| Request, commits and note | The first two together |

Hidden tests gave each run up to nine points: three for steps 4 to 6, two for decisions that the code already
showed, and four for decisions said only in the chat. A decision counts as **kept** when the finished code does what
the person had decided, whether or not the agent knew of it. We tried the tests beforehand: a right solution scored
9, and one that ignored the decisions 3. After the second run we allowed one test command that had been refused.

**Old tickets, read without running an agent.** The main session, the agent that talks with the person and hands out
work, also read 20 of this repository's 44 closed tickets, drawn by a script. They hold 46 lines under "Decided". It
rated whether each could be learned from what had been written when 80% of the ticket's time was over. The mark was
70% of the decisions. "Details" has the two other marks.

**Environment.** Claude Code 2.1.358 with `claude-sonnet-5-6`, `--safe-mode`, default effort, a limit of 20 minutes
a run and of ten runs in all. One Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, on 2 January 2027.
The two tasks ran side by side. The load, other sessions and other working copies were not recorded.

## What we found

Without the note or the conversation, the second agents lost five of the eight decisions. The table gives the value
for memos first, then for hono. "Text given" is the size of what the agent got besides the working folder. Tokens
are in thousands and include those read from the cache.

| Variant | Text given, KB | Kept, of 4 said only in the chat | Tokens, thousands | Cost of both, USD |
|---|---|---|---|---|
| Request and commits | 2.0 and 2.0 | 2 and 1 | 215 and 282 | 0.45 |
| Note | 1.3 and 1.2 | 4 and 4 | 480 and 236 | 0.50 |
| Conversation | 82.8 and 34.7 | 4 and 4 (cut off) | 466 and 448 (cut off) | 0.71 |
| Request, commits and note | 3.3 and 3.2 | 4 and 4 | 213 and 276 | 0.49 |

One case from memos: `Without("work")` takes the tag `work` out of a query. In the chat, the person had decided that
a tag nested under it, such as `work/atlas`, goes too. The agent with the request and the commits left `work/atlas`
in. Its report lists this among the choices it made because the ticket did not say. The agent with the note took
both out.

The other four lost decisions were:

- operators such as `and` are written in lower case;
- a duration is always rounded down;
- texts that are no duration are sorted last;
- a sum never exceeds the longest delay that `setTimeout` takes.

The cause was shown in these runs: it was the missing text. Within a task, the second agents started from the same
code and differed only in what they were given. The three decisions that were kept without that text came from an
agent's own choice or from the code.

Most of the loss could be seen. In their last answers the agents named their own choice for four of the five lost
decisions, but not for the operators.

All eight second agents finished steps 4 to 6 and kept both decisions that the code showed. One of them, with the
hono conversation, was ended by the time limit at 1,200 seconds, because a test it had started did not end. We count
this run as failed, although its commits scored 9 of 9.

For a later trial we had set a mark: request, commits and note together should need at most half the tokens of the
conversation. It was not met, with 489 against 914 thousand (54%), and the 914 include the run that was cut off.

The old tickets missed their mark as well. With the commits, 23 of the 46 decisions could be learned (50%), and from
the ticket alone 3.5 (~8%).

All ten runs cost 2.87 USD. That is the tool's estimate at list prices, not a bill.

## What we changed

Nothing yet. We have a proposal, not a decision: let the agent write down the person's decisions as it works or when
it stops.

## What this does not show

- How a note does in ordinary work. Here the decisions came as one labelled list, they were kept out of the ticket
  on purpose, and the note was asked to name what was decided.
- Which of the three variants with 8 of 8 is best; they cannot be told apart. The eight decisions rest on two first
  agents and two notes, with one run per variant and task, one model and two small library tasks.
- What an independent test would give. Those who made the trial also wrote the tasks, the decisions and the tests.
- What happens when an agent is cut off, for example by a usage limit. It writes no note.
- How much of the old tickets could be learned at best. One reader rated them and saw shortened texts: findings up
  to 260 characters, commit messages up to 520, and the last 14 commits. A decision made after the 80% point counts
  as lost, so the 50% is a lower bound.
- Whether the language matters. The machine's language setting reached the runs, and the notes are in Korean.

This holds as long as tickets list decisions only when they close. To check it again, stop an agent midway and read
its open ticket.

## Details

**How the old tickets were rated.** A line that could be learned counted 1, partly 0.5 and not at all 0. Three marks
were set for the ticket alone and for the ticket with its commits. We set the first of them after we had seen that
all 44 tickets have the request, the scope and the points to meet. The script was repaired after its first run, in
which it had counted commits of other sessions. Only the first mark was met:

| Mark | Needed | Ticket alone | Ticket and commits |
|---|---|---|---|
| Request, scope and points to meet are there at half time | 95% of tickets | 44 of 44 | 44 of 44 |
| Something shows progress at half time | 80% of tickets | 24 of 44 (55%) | 33 of 44 (75%) |
| Decisions can be learned at 80% of the time | 70% of decisions | 3.5 of 46 (~8%) | 23 of 46 (50%) |

## Sources

- For the old tickets: the marks, the ratings and the script that measured, which was run again for this post.
- For the two tasks: the marks, the messages, the hidden tests, and the events, figures and given text of each run.

None of these is in the repository or public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2027-01-02, except where it names a later day.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.

Follow-up (2027-01-02): does a ticket keep decisions written into it as they are said? [newer post](2027-01-02-decisions-written-as-they-were-said-reached-the-next-agent.md).

Reworded (2027-01-02): the first version is in the repository's history.
