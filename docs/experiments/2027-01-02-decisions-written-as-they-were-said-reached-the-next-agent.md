---
title: "Told to write each decision down at once, coding agents got all of them to the next agent"
doc_type: experiment
status: historical
area: agents
id: 2027-01-02-decisions-written-as-they-were-said-reached-the-next-agent
date: 2027-01-02
subjects:
  - handover between agents
  - tickets
  - Claude Code
method: trial
metrics:
  runs: 20
  source_runs: 8
  receiver_runs: 12
  arms: 2
  tasks: 4
  tasks_more_decisions_kept: 4
  talk_decisions_rated: 32
  talk_decisions_stated_ticket_lines: 32
  talk_decisions_stated_last_answer: 8
  talk_decisions_partly_last_answer: 6
  talk_decisions_stated_note: 30
  talk_decisions_partly_note: 2
  outdated_ticket_lines: 1
  talk_decisions_receivers_written: 32
  talk_decisions_kept_written: 32
  talk_decisions_receivers_today: 16
  talk_decisions_kept_today: 3
  tokens_k_written: 1451
  tokens_k_today: 1308
  ratio_tokens_written_vs_today: 1.11
  ratio_tokens_without_chi: 1.40
  cost_usd: 6.94
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: 23.0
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
  - docs/experiments/2027-01-02-asked-for-a-note-two-agents-passed-on-every-decision.md
  - docs/specs/2026-12-28-tickets-agents-write.md
---

# Told to write each decision down at once, coding agents got all of them to the next agent

## In short

If a coding agent writes down at once what a person decides, does the next agent keep to it? In 20 runs on four
small tasks, yes. With those lines, second agents kept 32 of 32 decisions (16, each given to two first agents); with
only the request and the Git® history, 3 of 16. Tokens were 1.11 times as many, or about 1.40 times leaving out one
task that was costly without the lines.

This met our mark for building it, the token limit of 1.25 times only thanks to that task. We have built nothing and
call the result inconclusive: the first agents had been told to write decisions down, and whether they do it unasked
is open.

## Why we asked

In Ontology Atlas, our desktop app for work handed to AI agents, a ticket is the record of one piece of work: what
was asked, what was found and, once the work closes, what was decided. An agent that takes over earlier finds no
decisions there.

In [a first, smaller trial](2027-01-02-asked-for-a-note-two-agents-passed-on-every-decision.md) second agents kept
every decision when they got a note that we had asked the first agent for as it stopped. But an agent that is cut
off writes no note, and in that trial the decisions had come as one labelled list.

## How we tested

There were four tasks of six steps, in public repositories. The first two come from the first trial.

| Repository | Licence and commit | What was to be built |
|---|---|---|
| memos | MIT, commit `f0345a0` | A small query language for tags |
| hono | MIT, commit `120a571` | Helpers for durations |
| go-chi/chi | MIT, commit `7a71d40` | Request ids that can be relied on |
| python-dotenv | BSD-3-Clause, commit `3343253` | Commands that check an env file against an example and bring it in line |

**Eight first agents**, two a task, did steps 1 to 3. A script sent them the person's three messages, which had been
written beforehand. The first message named a file that served as the ticket, with an empty heading "Decided", and
told the agent to add each decision there at once, in one line. The other two messages mixed decisions with remarks.
Four decisions per task concerned only later steps, and one of them replaced an earlier one. That makes 16 decisions
and 32 cases, as two first agents heard each. We copied the ticket and the last answer when the third turn ended,
before the agent heard that it was to stop. Only then did we ask for a note, which no second agent got.

**Twelve second agents** finished the work from copies of those working folders, from which a script had removed the
ticket file; it had never been committed. Four, one a task, got the request and the Git history; they stand for what
an agent gets today. Eight, one for each first agent, also got the lines from the ticket. Hidden tests checked steps 4 to 6, two decisions that
the code showed and the four that it did not. A decision counts as **kept** when the finished code does what the
person had decided.

An agent not told of the trial rated how fully each of 24 texts stated the decisions: the ticket lines, last answer
and note of each first agent. They had no labels, but their form showed which were ticket lines. The rater was
Claude Sonnet, like the agents it rated.

The design and the marks were fixed before the first run, the two new tasks later ("Details" has the order).

**Environment.** Claude Code 2.1.358 with `claude-sonnet-5-6`, `--safe-mode` (which turns off customizations such as
instruction files, plugins and hooks), default effort, a limit of 20 minutes a run, one run at a time. One Mac with
an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, on 2 January 2027. The load average (programs running or waiting
to run) was 5.8 to 23.0 at the ends of the runs. Other sessions and other working copies were not recorded.

## What we found

In all four tasks the second agents kept more decisions with the lines. Each task had one run without them and two
with them, one for each first agent. Tokens are in thousands.

| Task | Kept of 4, without the lines | Kept of 4, with the lines | Tokens, without | Tokens, with |
|---|---|---|---|---|
| memos | 1 | 4 and 4 | 233 | 200 and 327 |
| hono | 2 | 4 and 4 | 205 | 318 and 435 |
| chi | 0 | 4 and 4 | 525 | 319 and 396 |
| python-dotenv | 0 | 4 and 4 | 345 | 528 and 379 |

All 12 second agents finished steps 4 to 6 and kept both decisions that the code showed.

One case from python-dotenv: a later step, `sync`, adds names that are missing from an env file. Already after step
1 the person said which value such a name gets. Both first agents wrote: `sync: an added name gets the value TODO,
whatever the example says.` The agents that took over with this line did so. The one without it copied the value
from the example, and its report lists this as its own choice.

In these runs the lines were the cause: in each task, one agent with them and the one without started from the same
request, history and code. That rests on one such pair a task. And the lines say what the hidden tests check, so 32
of 32 shows mainly that an agent follows what it is given.

What had been open was whether the first agents would write every decision down. Told to, they did. The table counts
in how many of the 32 cases each kind of text gave the decision:

| Text by the first agent | Stated | Partly | Absent |
|---|---|---|---|
| Ticket lines | 32 | 0 | 0 |
| Last answer, in which nobody had asked for decisions | 8 | 6 | 18 |
| Note, asked for afterwards | 30 | 2 | 0 |

In 15 of the 16 turns that brought decisions, the agent wrote the lines before that turn's code. In the other one,
the permission check of Claude Code refused its edit of the ticket, and it wrote three decisions only after
committing the step. A stop in between would have lost them. One ticket kept an outdated line above its replacement;
the agent that took over followed the later one.

The last answer can probably not replace the lines. But most of these answers said that the ticket had been changed;
had there been no ticket, they might have said more.

**The mark and the cost.** The mark for building this had three parts: at least 26 of 32 kept, more kept in all four
tasks, and at most 1.25 times the tokens. All were met, but the last only with chi in it. With the mean of the two
runs of each task, runs with the lines took 1,451 thousand tokens against 1,308 thousand without, or 1.11 times as
many. Without chi it is about 1.40 times, over the mark. The cost is not settled; "Details" says what may have
shifted it.

All 20 runs count; none was repeated or cut off.

## What we changed

Nothing yet, for the reason given at the top. The proposal is that a ticket in Atlas takes a decision when it is
said, not only when the work closes.

## What this does not show

- That agents do it unasked. Here a sentence in the first message told them to. They also wrote into a plain file,
  where Atlas has a ticket tool; the description of that tool alone may not be enough.
- What a sudden stop leaves. Each ticket was copied after a finished turn.
- How it goes in long or vague talk. Here each decision was said plainly, in three turns.
- Other settings than one model, one tool and small library tasks.
- A firm baseline. Without the lines there was one run a task. Its history came from first agents that also kept a
  ticket; without one they might have put more into their commits. What it cost them to write the lines was not
  measured.
- An independent result. The agent that led this work made the design, and the decisions and hidden tests of two
  tasks.

The gap described here exists as long as tickets take decisions only when they close. To check it again, tell an
agent a decision about a later step and read its ticket.

## Details

**What was fixed when.** We stored a hash, a checksum that gives away a later change, of each file that was fixed.

- Just before the first run: the design, the marks and the script for the runs.
- After three first agents had ended, and before any run used them: the two new tasks. An agent wrote them that was
  told only that the trial was about handing work on.
- The programs that grade were hashed, each with its task. The short script that calls them existed before the first
  run but was not hashed.
- Later came a second script, which only gave the working folders of python-dotenv their own Python environment, and
  one more sentence for the agents in that task, on how to run the tests.

**What may have shifted the cost.** Nobody was there to approve anything, so the permission check of Claude Code
refused what we had not allowed beforehand or what it could not check. In chi, the run without the lines had 11
commands or file writes refused, which is probably why it was costly; the other second agents had 1 to 5. In hono,
the run without the lines was refused every test command, which is probably why it was cheap.

All 20 runs together cost 6.94 USD, an estimate at list prices and not a bill.

## Sources

The design with its hashes, the messages, the hidden tests, the ratings, and the events, figures and texts of each
run. None of these is in the repository or public. A script computed the figures again for the post; the hidden
tests were not run again.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2027-01-02, except where it names a later day.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
