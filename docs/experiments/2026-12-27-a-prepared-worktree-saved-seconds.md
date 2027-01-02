---
title: Installing packages before a coding agent starts saved it about 9 s in one trial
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

# Installing packages before a coding agent starts saved it about 9 s in one trial

## In short

A new worktree, a second folder for the same repository, starts without its packages. We wanted to know whether it
saves time, or a question to the person, when the app runs a person's set-up commands there before a coding agent
starts. In one pair of sessions it saved about 9 s and no question. The agent in the bare worktree installed the
packages by itself. The result of its checks came back at 47.6 s, and that of the other agent at 38.5 s.

We had asked for 60 s or a question saved, so we did not build the commands. The test was weak: with one small task
and a fast install, that gain was out of reach.

## Why we asked

Our desktop app starts coding agents in new worktrees. A plan for its settings proposed that a person could keep
set-up commands for each project, which the app would run before Claude Code starts. That would have cost a security
review and several new states on the screen.

We had counted the need the same day. Of 182 earlier worktrees, almost all of this repository, 124 had needed an
install, a link or a copy.

## How we tested

We made two new worktrees of this repository at one commit. In one of them, `pnpm install --frozen-lockfile` ran
beforehand. The other got nothing. Then one `claude -p` session started in each at the same moment, with the same
prompt, in auto permission mode and without MCP servers.

The task was a small change to a function that reads a parameter of an address, with new test cases. The prompt asked
that the test file and `pnpm typecheck` pass. It did not mention installing.

We had set the mark before the run. The prepared session had to reach its first passing check at least 60 s sooner, or
the other one had to stop and ask.

A script stamped every line of output with the seconds since the start. Both sessions ran their tests and the type
check in one command, so we have a stamp only for the end of that command. From the start and the duration that the
test runner prints, we estimated when the tests had passed.

**Environment.** Claude Code 2.1.358 with `claude-opus-5-6`, on a Mac with an Apple M5 Pro (18 cores, 64 GB), macOS
27.3, Node.js® 24.16.0 and pnpm 10.34.9. The repository held 16,834 files. We read the hardware after the run. The load
of the machine, other sessions and the effort setting were not recorded.

## What we found

The mark was not met. The gain is far below 60 s on either measure, and nobody was asked anything. "Prepared" is the
worktree with the packages installed beforehand, "bare" the one without:

| Measure | Prepared | Bare | Difference |
|---|---|---|---|
| Session ready | 16.6 s | 16.6 s | 0 s |
| Tests passed (estimate) | ~31 to 32 s | ~42 to 43 s | ~10 to 12 s |
| Result of the checks returned | 38.5 s | 47.6 s | 9.1 s |
| Session ended | 43.2 s | 52.9 s | 9.7 s |
| Questions asked | 0 | 0 | 0 |
| Cost at list price | $0.43 | $0.47 | $0.04 |

Both sessions passed all 8 tests and the type check.

### Where the seconds likely went

In the bare worktree, the agent saw at 21.1 s that the packages were missing. It made its edit and looked up how this
repository installs them. At 33.4 s it sent one command that held the install, the tests and the type check. The
install took 4.9 s of that, as pnpm reported. The other cost we can see is one more reply of the model, about 3.5 s.
These two probably make up the difference, but our data do not prove it.

Preparing takes time too. The install beforehand took 3.2 s. If a person has to wait for it, the gain of 9.1 s shrinks
to about 6 s.

### A gain of 60 s was out of reach

The bare session had its checks after 47.6 s, so nothing could have brought them 60 s sooner. Only a question, or a
much slower install, could have met the mark.

The result also fits our count. The count says how often a worktree needs to be set up, and this test says what it
costs when an agent does it. The need is common, the agents had typed those commands themselves, and here one such step
cost seconds.

## What we changed

We do not build the set-up commands now. That holds while a new worktree installs in seconds. To check it, time
`pnpm install --frozen-lockfile` in a new worktree. If it nears a minute, or if agents stop to ask for something that is
missing, run this test again.

## What this does not show

- This is one pair. There is no range, so a gain of about 9 s may be partly chance.
- The packages were already in the store of the Mac, and the install was very fast. A first download, a project that
  has to be compiled or a slower computer could give another answer.
- Asking was hardly possible. `claude -p` ran with its input closed, so a session could end with a question but not wait
  for an answer. Neither did, and no permission was refused.
- The task needed nothing private. We did not test a missing `.env` file, which an agent cannot make.
- This repository helps agents. Its documents describe how to set up a worktree, and the agent searched them.
- It was one small task. The computer also did other work, and both sessions shared its processors.

## Sources

- The raw logs of both sessions, the script of the run and its prompt, which are not public: every time, cost, version
  and number of tests in the table, and the install of 4.9 s.
- A measurement by the main session, the agent that set up the test, before the run: the install of 3.2 s. It is not in
  those logs.
- The plan for the settings of 2026-12-27: the mark and the 124 of 182 worktrees.
- `pnpm experiments:env`, run after the test: the hardware. `git ls-tree` at the measured commit: the number of files.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-27, except where it names a later day.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
