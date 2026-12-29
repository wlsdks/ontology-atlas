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

# Asked last, no ticket; asked first, a ticket

## Question

Where must the sentence that asks for a ticket before any edit stand, so that an
agent writes one unasked? For Claude Code, at the front of the tool server's
instructions or in the repository's `AGENTS.md`: 4 of 4 runs each wrote a ticket.
With the sentence last in those instructions, 0 of 4 did. Codex wrote none in 7
runs with the sentence near or at the front, and one in its one run with the
`AGENTS.md` rule.

## Why it mattered

A ticket tells a person what an agent set out to do. After 2.19.0 shipped them,
this repository had 0, and the app counted 7 branches worked on without one. The sentence stood after a seven-point card about building a map.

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
| First line, proxy | The new server; a proxy put that sentence into the very first line (Codex only) |

**Environment:** Claude Code 2.1.358 and Codex CLI 0.180.0 on one Mac,
2026-12-29, 10:47 to 11:29 KST. The repository has about 18,300 files. Claude Code
runs of one trial ran at the same time, with the maintainer's global
instructions. Load, sessions and worktrees were not sampled.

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
  tokens than the 2 without, too few runs to size the difference. The 12 runs cost
  18.92 USD by the tool's own count.

Codex, larger task. In the last two rows the request said to leave the commit to
the person, since the sandbox let no Codex run write to `.git`:

| Arm | Wrote a ticket |
|---|---|
| First, built | 0 of 1 |
| Rule | 1 of 1 |
| First line, proxy | 0 of 2 |
| First, built, no commit asked | 0 of 2 |
| First line, proxy, no commit asked | 0 of 2 |

- **Codex was not shown the sentence at the start: shown.** Its session record
  lists the server by the first line of its instructions only. The sentence is
  the second. The full text came with the tool descriptions, which the run with
  the rule looked up and the other never did.
- **Showing it is not enough: shown for these runs.** With the sentence in that
  first line, 1 of 4 runs called `start_ticket` before its first change. It was
  refused, because Codex worked in a copy it had made to get around the
  read-only `.git`. Another said it would write a ticket and did not.
- With the rule, it wrote the ticket before its first file change and widened the
  scope once, with a reason, after editing files there. It closed the ticket with
  the commit marked as not met: the sandbox kept `.git` read-only in both runs.
- Not counted: a Codex start that ended after 2 seconds, on a model the account
  could not use.

## What we changed

Decision `1853c887`: the sentence now stands near the front of the server's
instructions, as in the built arm. The app still offers the `AGENTS.md` rule, for
agents such as Codex. This repository's `AGENTS.md` got it in one sentence, a
wording not tested on its own.

## What it does not show

- One or two runs an arm, with one model each.
- One repository, this very product, and both tasks about tickets: its agents may
  be more willing.
- Place and wording were never separated, and no arm put an unrelated sentence
  in front.
- Neither the tickets' content nor the effect on map building was scored.
- The authors of the feature ran the trial.

This holds while the instructions keep that order and the agents load them this
way. To recheck, give an agent in a fresh clone a file-changing request and look
for `start_ticket` before its first edit.

## Sources

- Event streams of the 20 runs: the figures and the order of calls.
- The agents' session records: requests, versions, instructions shown.
- The maintainer's working ticket of that day: 0 tickets, 7 branches.
- Decisions `4c537888` and `1853c887`. The raw files are not kept.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.
