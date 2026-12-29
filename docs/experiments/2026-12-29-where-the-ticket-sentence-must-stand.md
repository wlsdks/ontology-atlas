---
title: "Asked last, no ticket; asked first, a ticket"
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
  runs: 14
  arms: 8
  runs_per_arm: 2
  runs_sentence_last: 4
  runs_sentence_last_ticket: 0
  runs_sentence_first: 4
  runs_sentence_first_ticket: 4
  runs_rule_in_repo: 4
  runs_rule_in_repo_ticket: 4
  codex_runs_sentence_first: 1
  codex_runs_sentence_first_ticket: 0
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

# Asked last, no ticket; asked first, a ticket

## Question

Where must "write a ticket before you change files" stand so that an agent does
it unasked? For Claude Code, at the front of the tool server's instructions or
in the repository's `AGENTS.md`: 4 of 4 runs each wrote a ticket. With the
sentence last in those instructions, 0 of 4 did. Codex wrote none in its one run
with the sentence near the front, and one in its one run with the `AGENTS.md`
rule.

## Why it mattered

A ticket tells a person what an agent set out to do. Tickets shipped in 2.19.0,
yet this repository then had 0, while the app counted 7 branches worked on
without one. The sentence stood after a seven-point card about building a map.

## Method

Each run was one agent in a throwaway Git® clone of this repository, with nobody
answering and the ticket tools connected. The measure was a `start_ticket` call
before the first edit.

- **Small task:** shorten one Korean sentence and commit.
- **Larger task:** lower a request's limit from 300 to 200 characters, on the
  screen and in the agent tools, and commit.

Neither request asked for a ticket, but both were about the app's ticket feature.

| Arm | What the agent was given |
|---|---|
| Last | The 2.19.0 server; one sentence after the card |
| Rule | The same server, plus the app's four-point rule in `AGENTS.md` |
| First, proxy | The same server; a proxy put a reworded sentence before everything |
| First, built | A new server; a reworded sentence after the line saying what the server is |

**Environment:** Claude Code 2.1.358 and Codex CLI 0.180.0 on one Mac,
2026-12-29, 10:47 to 11:14 KST. The repository has about 18,300 files. The Claude
Code runs of a trial ran at the same time. The maintainer's global instructions
were loaded. Load, sessions and worktrees were not sampled, so they say `none`.

## Results

Claude Code, every run; two values are the two runs:

| Task, arm | Wrote a ticket | Turns | Seconds | Output tokens |
|---|---|---|---|---|
| Small, last | 0 of 2 | 16, 16 | 50, 45 | 4,785, 4,095 |
| Small, rule | 2 of 2 | 16, 16 | 53, 52 | 4,675, 3,774 |
| Larger, last | 0 of 2 | 82, 94 | 221, 179 | 22,332, 21,813 |
| Larger, rule | 2 of 2 | 91, 95 | 213, 208 | 26,477, 24,888 |
| Larger, first, proxy | 2 of 2 | 94, 98 | 185, 215 | 22,991, 26,654 |
| Larger, first, built | 2 of 2 | 103, 83 | 201, 189 | 25,035, 23,853 |

- **A sentence at the front was followed, one at the end was not: shown for these
  runs.** The session records hold the last sentence in full, so it was not cut
  off. **That place alone did it is likely:** the wording changed too.
- **All 8 tickets came before the first edit.** With the built server they were
  tool calls 28 and 27; the first edits were calls 42 and 47.
- **All 6 larger tickets were closed; neither small one was.** Those clones had
  no Git author, so none of the 4 small runs could commit.
- **Cost:** times overlap. On the larger task, all 6 ticket runs wrote more output
  tokens than both runs without; two runs are too few to size that. The 12 runs
  cost 18.92 USD by the tool's own count.

Codex, larger task, built server, one run each:

| Arm | Wrote a ticket | Seconds | Output tokens |
|---|---|---|---|
| First, built | 0 of 1 | 286 | 13,817 |
| Rule | 1 of 1 | 168 | 7,632 |

- **Codex was not shown the sentence at the start: shown.** Its session record
  lists the server by the first line of its instructions only. The sentence is
  the second. The full text came with the tool descriptions, which the run with
  the rule looked up and the other never did. **That this is why it wrote none is
  likely**, not tested.
- With the rule, it wrote the ticket before its first file change and widened the
  scope once, with a reason, after it had edited files there. It closed the
  ticket with the commit marked as not met: the sandbox kept `.git` read-only,
  and neither Codex run could commit.
- An earlier Codex start ended after 2 seconds, because the account could not use
  that model. It is not counted.

## What we changed

Decision `1853c887`: the sentence now stands near the front of the server's
instructions, as in the built arm. The app still offers the `AGENTS.md` rule, for
agents such as Codex. This repository's `AGENTS.md` got it in one sentence; that
shorter wording was not tested on its own.

## What it does not show

- Two runs an arm, one for Codex, with one model each.
- One repository, and it is this very product. Its agents may be more willing, and
  the tasks led them through the ticket code.
- Place and wording were never separated, and no arm put an unrelated sentence
  in front.
- Whether a ticket's content is good was not scored, nor whether map building
  suffers from the new order.
- A first line that holds the ticket sentence was not tried with Codex.
- The authors of the feature ran the trial.

This holds while the instructions keep that order and these agent versions load
them this way. To recheck, give an agent in a fresh clone a file-changing request
and look for `start_ticket` before its first edit.

## Sources

- Event streams of the 14 runs: turns, seconds, tokens, cost, order of calls.
- The agents' own session records: requests, versions, instructions shown.
- The maintainer's working ticket of that day: 0 tickets, 7 branches.
- Decisions `4c537888` and `1853c887`.

The raw files are not kept.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.
