---
title: "Told to write decisions down, agents passed on all of them"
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

# Told to write decisions down, agents passed on all of them

## Question

If the working agent writes each decision into the ticket as the person says it,
does the next agent keep it? In 20 runs, yes: receivers given those lines kept 32
of 32 decisions, those without them 3 of 16. More were kept in 4 of 4 tasks.

The first agents had been told to write decisions down. Tokens were 1.11 times
those without the lines; one costly run hides a higher mean in three tasks.

## Why it mattered

In [the pilot](2027-01-02-asked-for-a-note-two-agents-passed-on-every-decision.md)
a note asked for at the stop kept every decision. An agent that is cut off writes
none, and there the decisions came as one labelled list.

## Method

Four tasks of six steps: the pilot's in memos (MIT, `f0345a0`) and hono (MIT,
`120a571`), new ones in go-chi/chi (MIT, `7a71d40`) and python-dotenv
(BSD-3-Clause, `3343253`). The person's two later messages mixed decisions with
remarks. Four per task concerned only later steps; one replaced an earlier one.

**Eight sources,** two a task, did steps 1 to 3. The first message named a ticket
file, with an empty heading "Decided", and said to add each decision at once in
one line. Ticket and last answer were taken as the third turn ended, before the
source heard that it stops. Then it was asked for a note, which no receiver got.

**Twelve receivers** finished the work from copies of those checkouts. "Today",
one a task, got the request and the Git® history; "written", one a source,
also the ticket lines. Hidden tests graded steps 4 to 6, two decisions the code
showed, and the four it did not.

An agent not told of the trial rated 24 unlabelled texts, though their form showed
which were ticket lines. It ran on Claude Sonnet, like the agents it rated.

**Fixed before.** Design, marks and a run script were hashed just before the first
run. The short script that calls each task's grader existed then but was not
hashed; the graders were, each with its task. Later came:

- Two new tasks, written while the first sources ran by an agent told only that
  the trial was about handing work on. They were hashed after three had ended and before any run used them.
- A second script, which only gave Python checkouts their own environment, and a
  sentence on running the tests for python-dotenv.

**Environment:** Claude Code 2.1.358, `--safe-mode`, default effort, a 20-minute
guard, one run at a time; one Mac, 2027-01-02. Load at the runs' ends was 5.8 to
23.0.

## Results

| Text | Stated | Partly | Absent |
|---|---|---|---|
| Ticket lines | 32 | 0 | 0 |
| Last answer, nobody asked | 8 | 6 | 18 |
| Note, asked for afterwards | 30 | 2 | 0 |

In 15 of the 16 turns that brought decisions, the source wrote the lines before
that turn's code. In one, its ticket edit was refused and it wrote three decisions
only after committing the step; a stop in between would have lost them. One ticket
kept an outdated line above its replacement; its receiver followed the later one.

| Task | Kept, today | Kept, written | Thousand tokens, today | Thousand tokens, written |
|---|---|---|---|---|
| memos | 1 of 4 | 4 and 4 | 233 | 200 and 327 |
| hono | 2 of 4 | 4 and 4 | 205 | 318 and 435 |
| chi | 0 of 4 | 4 and 4 | 525 | 319 and 396 |
| python-dotenv | 0 of 4 | 4 and 4 | 345 | 528 and 379 |

All 12 finished steps 4 to 6 and kept both visible decisions.

- **The lines are the cause: shown for these runs.** On each first
  checkout both arms had the same request, history and code. The lines say what
  the hidden tests check, so 32 of 32 shows mainly that an agent follows what it is
  given. Open was whether sources would write every decision down; told to, they did.
- **The mark for "build it" is met in all three parts:** at least 26 of 32
  kept, more in all four tasks, at most 1.25 times the tokens.
- **The token part hangs on chi.** Without it the figure is ~1.40, over the mark.
  Its "today" run was refused 11 commands or file writes, **likely** why it was
  dear; other receivers were refused 1 to 5. In hono the "today" run was refused
  every test command, **likely** why it was cheap. The cost is not settled.
- **The last answer does not replace the lines: likely.** Most said that the
  ticket had been changed; without one they might have said more.

All 20 runs counted; none was repeated or cut. They cost 6.94 USD, an estimate at
list prices, not a bill.

## What we changed

Nothing yet. The mark was met, but the verdict is "inconclusive": nothing is built,
and whether agents do this untold is open. The proposal: an Atlas ticket takes a
decision as it is said, not only when the work closes.

## What it does not show

- **That agents do it unasked.** A sentence told them to, and the file stands in
  for Atlas's ticket tool, whose description alone may not be enough.
- **A sudden stop.** Each ticket was taken after a finished turn.
- **Long or vague talk.** Each decision was said plainly, in three turns.
- **Other settings.** One model, one tool, small library tasks.
- **The baseline.** "Today" had one run a task. Its history came from sources that
  also had a ticket; without one they might have put more into their commits. What
  writing the lines cost them was not measured.
- **Independence.** The same lead made the design, and the decisions and hidden
  tests of two tasks. The 32 are 16 decisions, each said to two sources.

This holds while tickets take decisions only at their close. To recheck, tell an
agent a decision for a later step and read its ticket.

## Sources

Design and hashes, prompts, hidden tests, ratings, and each run's events, figures
and texts; none is in the repository. A script recomputed the figures; the hidden
tests were not rerun.

Written and reviewed by AI agents; the maintainer saw a summary and agreed to
publish.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.
