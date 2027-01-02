---
title: "If asked early on, Claude Code wrote a ticket in 4 of 4 runs; if asked last, in 0 of 4"
doc_type: experiment
status: historical
area: agents
id: 2026-12-29-where-the-ticket-sentence-must-stand
date: 2026-12-29
subjects:
  - tickets
  - MCP server instructions
  - AGENTS.md rule
method: trial
metrics:
  runs: 20
  arms: 11
  runs_per_arm: 2
  runs_sentence_last: 4
  runs_sentence_last_ticket: 0
  runs_sentence_first: 4
  runs_sentence_first_ticket: 4
  runs_rule_in_repo: 4
  runs_rule_in_repo_ticket: 4
  codex_runs_sentence_first: 3
  codex_runs_sentence_first_ticket: 0
  codex_runs_sentence_in_first_line: 4
  codex_runs_sentence_in_first_line_ticket: 0
  codex_runs_rule_in_repo: 1
  codex_runs_rule_in_repo_ticket: 1
  cost_usd: 18.92
verdict: adopted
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
  rustc: "1.101.0 (4fe83d837 2026-12-22)"
  models: "tested-claude-code: claude-opus-5-6 high; tested-codex: gpt-6-luna medium"
  ci_runner: none
  base_commit: "9603ced831a57cdccc4ec7f861eebedfb8b7c66c"
links:
  - docs/specs/2026-12-28-tickets-agents-write.md
  - docs/records/decisions/2026-12-28-agents-write-tickets-without-asking-4c537888-dc53-4753-b7e6-ebeb38c5135e.md
  - docs/records/decisions/2026-12-29-ticket-rule-stands-first-1853c887-a842-4e2e-bbd5-1c1e8257c5e7.md
---

# If asked early on, Claude Code wrote a ticket in 4 of 4 runs; if asked last, in 0 of 4

## In short

Our tool server asks a coding agent to write a ticket, a note of what it will do, before any edit. We tested where
that sentence must stand. Near the front of the server's instructions, Claude Code wrote a ticket in 4 of 4 runs,
all on the larger of two tasks. At the end, it did so in 0 of 4. As a rule in the repository's `AGENTS.md`, it
worked in 4 of 4.

We moved it near the front. Codex, another agent, wrote none in 7 runs with it there or in the first line, and one
in its one run with the rule. Each setup ran once or twice a task, and the wording changed too.

## Why we asked

A ticket tells a person what an agent set out to do. Version 2.19.0 of Ontology Atlas, our desktop app with a map of
a codebase, brought tickets. After it, this repository had none. The app counted 7 branches that agents had worked
on without one. The sentence that asks for a ticket stood at the end of our server's instructions, behind seven
points about how to build a map.

## How we tested

Each run was one agent in a throwaway Git® clone of this repository. Nobody answered it, and the ticket tools were
connected. We counted whether it called `start_ticket` before its first edit.

There were two tasks. Neither asked for a ticket, but both were about the ticket feature of the app:

- The **small** one: shorten one Korean sentence and commit.
- The **larger** one: lower the limit of a request from 300 to 200 characters, on the screen and in the tools for
  agents, and commit.

The sentence stood in one of five places:

| Setup | What the agent was given |
|---|---|
| Last | The server of 2.19.0, with the sentence after the seven points |
| Rule | The same server, and the app's rule of four points in `AGENTS.md` |
| Front, by proxy | The same server. A proxy, a program between the two, put a reworded sentence before everything |
| Front, built in | A new server, with a reworded sentence after the line that says what the server is |
| First line, by proxy | The new server. A proxy put that sentence into the very first line. Only Codex got this |

**Environment.** Claude Code 2.1.358 with `claude-opus-5-6` at high effort, and Codex CLI 0.180.0 with `gpt-6-luna`
at medium effort. One Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3, on 29 December 2026 from 10:47 to
11:29 KST. The repository has about 18,300 files. Claude Code also had the maintainer's global instructions. The
load, other sessions and other working copies were not recorded.

## What we found

### Claude Code

Whether a ticket was written followed the place of the sentence in every run. The table counts the runs that wrote
one. On the small task we did not try the front:

| Setup | Small task | Larger task |
|---|---|---|
| Last | 0 of 2 | 0 of 2 |
| Rule in `AGENTS.md` | 2 of 2 | 2 of 2 |
| Front, by proxy | not run | 2 of 2 |
| Front, built in | not run | 2 of 2 |

In these runs the sentence was followed near the front and not at the end. The session records hold the last
sentence in full, so it had not been cut off. The place alone probably did it, but we cannot be sure, because the
wording changed too.

All 8 tickets came before the first edit. With the sentence built in, the agents opened the ticket at tool calls 28
and 27 and made the first edit at calls 42 and 47. They closed all 6 tickets of the larger task and neither of the
small one. The clones of the small task had no Git author, so none of its 4 runs could commit.

The times with and without a ticket overlap. On the larger task, all 6 runs with a ticket wrote more output tokens
than the 2 without. That is too few runs to say how much more.

### Codex

Codex had only the larger task. Its sandbox let no run write to `.git`, so in the last two rows the request said to
leave the commit to the person:

| Setup | Wrote a ticket |
|---|---|
| Front, built in | 0 of 1 |
| Rule in `AGENTS.md` | 1 of 1 |
| First line, by proxy | 0 of 2 |
| Front, built in, no commit asked | 0 of 2 |
| First line, by proxy, no commit asked | 0 of 2 |

Our data show that Codex did not see the sentence at the start. Its session record lists the server by the first
line of its instructions only, and our sentence is the second. The full text came with the descriptions of the
tools. The run with the rule looked those up, and the run with the sentence built in never did.

Showing the sentence was not enough either. With it in the first line, 1 of 4 runs called `start_ticket` before its
first change. The call was refused, because Codex worked in a copy that it had made to get around the read-only
`.git`. Another run said that it would write a ticket and did not.

With the rule, Codex wrote the ticket before its first change to a file. It later widened the ticket's scope once
and gave a reason, after it had already edited files there. It closed the ticket with the commit marked as not met.

## What we changed

By decision `1853c887`, the sentence moved within one text, the instructions that our tool server sends to an agent
that connects (`7a3e9d4453`). That text begins with a line that says what the server is. The sentence is now the
second paragraph, right after that line and before the points about building a map, as in the setup "front, built
in". It used to stand behind those points. The wording changed as well:

| | The sentence |
|---|---|
| Before, at the end | `Before you change files for a task: start_ticket; at its end update_ticket({close}).` |
| After, near the front | `A task that changes files begins with start_ticket, before the first edit, and ends with update_ticket({close}): the person follows it there. Questions need none.` |

The wording was changed twice more that day (`6ca4880fc6`, `e07d953bb0`). The place stayed.

The app still offers the rule for `AGENTS.md`, for agents such as Codex. This repository's own `AGENTS.md` got the
rule in one sentence. We did not test that wording on its own.

## What this does not show

- Each setup had one or two runs on a task, with one model for each of the two programs.
- It was one repository, this very product, and both tasks were about tickets. Its agents may be more willing to
  write one.
- We never changed the place without the wording, and no setup put an unrelated sentence in front.
- We scored neither what the tickets said nor the effect on the building of maps.
- The authors of the feature ran the trial.

The result holds while the instructions keep that order and the agents load them in this way. To check it again,
give an agent in a fresh clone a request that changes files, and look for `start_ticket` before its first edit.

## Details

Every run of Claude Code. Two values are the two runs:

| Task, setup | Wrote a ticket | Turns | Seconds | Output tokens |
|---|---|---|---|---|
| Small, last | 0 of 2 | 16, 16 | 50, 45 | 4,785, 4,095 |
| Small, rule | 2 of 2 | 16, 16 | 53, 52 | 4,675, 3,774 |
| Larger, last | 0 of 2 | 82, 94 | 221, 179 | 22,332, 21,813 |
| Larger, rule | 2 of 2 | 91, 95 | 213, 208 | 26,477, 24,888 |
| Larger, front, by proxy | 2 of 2 | 94, 98 | 185, 215 | 22,991, 26,654 |
| Larger, front, built in | 2 of 2 | 103, 83 | 201, 189 | 25,035, 23,853 |

Runs of one trial ran at the same time. These 12 runs cost 18.92 USD by the tool's own count.

We did not count one start of Codex that ended after 2 seconds, on a model that the account could not use.

## Sources

- The event streams of the 20 runs: the figures and the order of the calls.
- The agents' session records: requests, versions and the instructions that were shown.
- Decision `1853c887`, for the missing tickets and the 7 branches. The count was taken from the maintainer's working
  ticket of that day, which is not public.
- Decision `4c537888`, for what a ticket keeps.
- Commit `7a3e9d4453`, for the two wordings and where they stand.

The event streams and session records are not public, and the raw files are not kept.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-29, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
