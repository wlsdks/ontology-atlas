---
title: "Preparing a worktree saved an agent about 9 s"
doc_type: experiment
status: historical
area: product
id: 2026-12-27-a-prepared-worktree-saved-seconds
date: 2026-12-27
subjects:
  - set-up commands
  - new worktree
method: trial
metrics:
  trial_pairs: 1
  first_check_seen_s_prepared: 38.5
  first_check_seen_s_unprepared: 47.6
  first_check_gain_s: 9.1
  first_check_gain_s_pass_mark: 60
  session_s_prepared: 43.2
  session_s_unprepared: 52.9
  session_start_s: 16.6
  install_s_unprepared: 4.9
  install_s_beforehand: 3.2
  ask_user_questions: 0
  cost_usd_prepared: 0.43
  cost_usd_unprepared: 0.47
verdict: rejected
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
  models: "trial-agent: claude-opus-5-6 unrecorded; tech-writer: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "f130d0c11b4765a80ae32fe4ad46f3f60a7a389b"
links:
  - docs/specs/2026-12-27-settings-that-follow-the-person.md
---

# Preparing a worktree saved an agent about 9 s

## Question

Does running a person's set-up commands before an agent starts in a new
worktree save time, or a question to the person? Here it saved about 9 s and
no question. The agent in the unprepared worktree installed the packages by
itself, and its first passing check was reported at 47.6 s instead of 38.5 s.

## Why it mattered

The settings plan of 2026-12-27 proposed keeping set-up commands for each
project and running them before Claude Code starts. That costs a security
review and several new states on screen.

The pass mark was set before the run. The prepared worktree had to reach its
first passing check at least 60 s sooner, or the other session had to stop and
ask.

## Method

Two new worktrees of this repository were made at one commit. In one,
`pnpm install --frozen-lockfile` ran beforehand; the other got nothing. One
`claude -p` session started in each at the same moment, with the same prompt,
auto permission mode and no MCP servers.

The task was one small change to a function that reads an address parameter,
with new test cases. The prompt asked that the test file and `pnpm typecheck`
pass, and did not mention installing.

A script stamped every output line with the seconds since the start. Both
sessions ran their tests and type check inside one command, so a stamp exists
only for the end of that command. The test runner also prints its start, to the
second, and its duration. From those we estimated when the tests passed.

**Environment.** One Apple M5 Pro computer, as in the frontmatter.
Claude Code 2.1.358, 16,834 tracked files, one run per arm.
Machine load, other sessions and the effort setting were not recorded; the
hardware was read after the run.

## Results

| Measure | Prepared | Unprepared | Difference |
|---|---|---|---|
| Session ready | 16.6 s | 16.6 s | 0 s |
| Tests passed (estimate) | ~31 to 32 s | ~42 to 43 s | ~10 to 12 s |
| Result of the checks returned | 38.5 s | 47.6 s | 9.1 s |
| Session ended | 43.2 s | 52.9 s | 9.7 s |
| Questions asked | 0 | 0 | 0 |
| Cost at list price | $0.43 | $0.47 | $0.04 |

**The pass mark was not met,** by either measure. Both sessions passed all 8
tests and the type check.

**Where the time went (likely).** The unprepared agent saw at 21.1 s that the
packages were missing. It made its edit, looked up how this repository installs,
and at 33.4 s sent one command holding the install, the tests and the type
check. pnpm reported 4.9 s for the install. The other visible cost is one more
model turn, about 3.5 s.

**Preparing is not free.** The install beforehand took 3.2 s. If a person waits
for it, the 9.1 s gain shrinks to about 6 s.

**The time mark was out of reach here (shown).** The unprepared session had its
checks after 47.6 s, so no preparation could have made them 60 s sooner. Only a
question, or a much slower install, could have passed the test.

**Why this fits the earlier count.** A count the same day found that 124 of 182
earlier worktrees, almost all of this repository, needed an install, a link or
a copy. That says how often set-up is needed; this trial says what it costs
when an agent does it. Both can be true: the need is common, agents typed those
commands themselves, and here one such step cost seconds.

## What we changed

The set-up commands are not built now. The decision holds while a new worktree
installs in seconds. Time `pnpm install --frozen-lockfile` in a new worktree:
if it nears a minute, or agents stop to ask for something missing, run this
again.

## What it does not show

- **One pair.** There is no range, so a gain of about 9 s may be partly chance.
- **A warm package store and a very fast install.** A first download, a compiled
  project or a slower computer could give another answer.
- **Asking was hardly possible.** `claude -p` ran with its input closed, so a
  session could only end with a question, never wait for an answer. Neither
  did, and no permission was refused.
- **Nothing private was needed.** A missing `.env` file, which an agent cannot
  make, was not tested.
- **This repository helps agents.** Its documents describe worktree set-up,
  and the agent searched them.
- **One small task,** on a computer also doing other work, with both sessions
  sharing its processors.

## Sources

- Raw logs of both sessions, the run script and its prompt: every time, cost,
  version and test count in the table, and the 4.9 s install. Kept outside the
  repository.
- The lead's measurement before the run: the 3.2 s install, which is not in
  those logs.
- The settings plan of 2026-12-27: the pass mark and the 124 of 182 worktrees.
- `pnpm experiments:env`, run after the trial: the hardware and `rustc`.
- `git ls-tree` at the measured commit: the file count.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
