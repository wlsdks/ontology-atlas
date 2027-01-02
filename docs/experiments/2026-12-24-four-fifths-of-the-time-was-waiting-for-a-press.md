---
title: Of 486 seconds in three agent jobs, 384 were a wait for someone to allow a command
doc_type: experiment
status: historical
area: product
id: 2026-12-24-four-fifths-of-the-time-was-waiting-for-a-press
date: 2026-12-24
subjects:
  - agent permission question
  - wiki writing
  - missing-parts check
method: trial
metrics:
  runs_per_arm: 1
  permission_questions_before: 5
  permission_questions_after: 0
  turn_s_before: 486.3
  turn_s_after: 74.8
  permission_wait_s_before: 383.9
  permission_wait_s_median: 73.0
  permission_wait_share_pct: 79
  agent_s_before: 102.4
  control_turn_s_before: 16.6
  control_turn_s_after: 15.2
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: 67.03
  load_avg_1m_max: 78.06
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; implementer: opus high; app-agent: opus unrecorded"
  ci_runner: none
  base_commit: "d412d24a00cded97dbd905e370a88f4b67428a89"
links:
  - docs/experiments/2026-12-24-green-tests-then-the-built-app.md
---

# Of 486 seconds in three agent jobs, 384 were a wait for someone to allow a command

## In short

An AI agent in our app wrote five wiki pages in 4 min 29 s, and on a later version of the app in 53 s. We wanted to know
whether the agent had become faster. Mostly it had not. In three jobs together, 384 of 486 seconds (79%) had gone into
waiting for someone to press "Allow once". On the later version the agent asked for no permission, and the same jobs took
75 seconds.

The app's requests now ask the agent to do without commands, and no permission became wider. Each job ran once per version,
and a script did the pressing, so the seconds say little about real people. The finding is that five questions
became none.

## Why we asked

Our desktop app, Ontology Atlas, has a chat in which an AI agent works on a folder for the person. It may read files
freely. When it wants to run a shell command, it stops until the person allows it.

Our first notes said that writing the wiki pages had dropped from more than five minutes to less than one. That reads as
if the agent had become faster. But a slow agent and a waiting agent need different repairs, so we looked at where the
time had gone.

## How we tested

The main session, itself an AI agent, drove a built version of the app with a script. It ran three jobs on early versions,
and again about four hours later on versions with the repairs:

- explain code that had changed;
- propose a corrected sentence for the map;
- write wiki pages from six files.

A fourth job, a report that answers a question, asked for no permission on either version. We use it as the comparison. The
folder was a made-up online shop.

The agent's own log has a time for every step. We counted as waiting the time from the moment the agent asked to run a
command until its result came back. That includes the run of the command itself, which we did not time apart. The 4
min 29 s and the 53 s above come from another clock, the app's own record, which runs from the press of the button to
the end of the whole run. The times below come from the agent's log and are a little shorter.

**Environment.** One Mac with an Apple M5 Pro (18 cores), macOS 27.3, shared with other builds. The agent in the app
ran on `claude-opus-5-6`. Other commands read the load over one minute: 67 at the start, 31 to 76 during the early
runs, and 71 to 78 during the later run of the first two jobs. Nobody read it during the later run of the wiki job.
The early wiki job ran on commit `d412d24a00`, and the two other early jobs on `a78789f716`. The later versions were
`65ffe2242a` and `860d02aca4`.

## What we found

Most of the early time was waiting, in each of the three jobs. The comparison job hardly changed. All times are in seconds
and come from one run each:

| Job | Early: whole | Early: waiting | Early: agent at work | Later: whole |
|---|---|---|---|---|
| Explain changed code | 112.2 | 94.5 | 17.7 | 14.6 |
| Propose a corrected sentence | 107.9 | 90.1 | 17.8 | 13.5 |
| Write pages from six files | 266.2 | 199.3 | 66.9 | 46.7 |
| **Sum** | **486.3** | **383.9** | **102.4** | **74.8** |
| Report that answers a question (comparison) | 16.6 | 0 | 16.6 | 15.2 |

The agent had asked five times, and the waits were 62.5, 63.8, 73.0, 90.1 and 94.5 seconds. In the later runs it did not
ask at all.

### What the agent had asked for

The wiki job shows what such a wait is for. The agent asked to run three commands:

| Command | What it was for |
|---|---|
| First | List the files and work out their digests. A digest is a short code that shows whether a file has changed |
| Second | Check how a file name was spelled |
| Third | Change the spelling of names in its own pages, to get round [a fault in our app](2026-12-24-green-tests-then-the-built-app.md) |

All five pages existed 2 min 1 s after the request. The rest of the 4 min 26 s in the agent's log went into checking them,
and mostly into the wait for the second and the third command.

The two other jobs asked for one command each. Both commands only read: digests, the history, a search.

## What we changed

- The app works out the digests itself and sends them with the request for wiki pages. The request says that no command is
  needed (`32001c19b8`).
- The requests of the two other jobs ask the agent to use its tools for reading files (`f28ca26090`).
- The fault with the file names is repaired (`01d0da0ef5`).
- When an agent does wait, the list of wiki pages now says so and leads to the question. Before, it said "writing".

No permission became wider, and a shell command still asks.

We now believe that one should first count how often an agent stops for a person, and only then try to make it faster.
Where it stops to run a command, one can send it beforehand what it wanted to learn from that command. That is a
belief and not a result of this test.

## What this does not show

- How long a person takes. The script looked at the app again after fixed pauses of 45 to 60 s. Someone at the screen may
  press at once, and someone in another window much later. That is why the number of questions is our finding, and not the
  seconds.
- That the agent itself became faster. Its own time fell from 102.4 to 74.8 s. But the later runs went on in the same
  conversation, and it had read these files before.
- Which change removed which question. They came together, along with newer code from `main`.
- How much the times vary. Each job ran once on each version.
- That no question will come back. The request asks the agent not to use commands, and does not stop it.

To see whether this still holds, write pages from six new files in a new conversation and count the questions.

## Sources

- The agent's own log of the session, kept by the test version of the app, for the start and the end of each job and of
  each command. A script added them up.
- The record that the app keeps in the wiki folder, for the 4 min 29 s and the 53 s. They run from the press to the end of
  the whole run.
- The pictures of the app, for the commands that the agent asked for. The message of commit `32001c19b8` says that two of
  the three were for digests. We did not resolve the difference.
- The transcript of the main session, for the pauses of the script and the load.
- The messages of the commits named above.

The log, the record, the pictures and the transcript are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
