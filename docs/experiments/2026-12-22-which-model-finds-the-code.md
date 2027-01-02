---
title: Claude Haiku 5.5 found 20 of the 23 files to change, but named 22 others as well
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-which-model-finds-the-code
date: 2026-12-22
subjects:
  - code-lookup
method: trial
metrics:
  questions: 12
  lookup_runs: 48
  runs_per_arm: 12
  files_to_find: 23
  files_found_haiku_medium: 18
  files_found_haiku_high: 20
  files_found_sonnet_medium: 20
  files_found_opus_medium: 22
  files_named_haiku_medium: 41
  files_named_haiku_high: 42
  files_named_sonnet_medium: 27
  files_named_opus_medium: 26
  cost_usd: 5.29
  cost_usd_lookup_haiku_medium: 0.173
  cost_usd_lookup_haiku_high: 0.471
  cost_usd_lookup_sonnet_medium: 1.600
  cost_usd_lookup_opus_medium: 3.043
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
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; code-lookup: haiku medium; code-lookup: haiku high; code-lookup: sonnet medium; code-lookup: opus medium"
  ci_runner: none
  base_commit: "61b4eb1e039771090bf31f9d902443120db6c027"
links:
  - docs/experiments/2026-12-22-where-the-agents-cost-goes.md
---

# Claude Haiku 5.5 found 20 of the 23 files to change, but named 22 others as well

## In short

Before an agent can fix a bug, it has to find the files that hold it. We wanted to know which model should do that, so
we asked about 12 past fixes, which had changed 23 files. Claude Haiku 5.5 at effort `high` found 20 of them for $0.47
in all. Claude Sonnet 5.6 at `medium` also found 20, for $1.60. But Haiku named 22 files outside the answer, and Sonnet 7.
Claude Opus 5.6 at `medium` found 22, named 4 outside it, and cost $3.04.

We changed no agent's model on this evidence. Each model ran once per question at each
effort, which is too little to rank them.

## Why we asked

AI agents write the code of our desktop app, Ontology Atlas, and they look code up all the time. In our [count of two
weeks](2026-12-22-where-the-agents-cost-goes.md), the replies in which an agent read or searched made up 42% of what
the agents that write code had cost (in a table under "Details" there). We wanted to know which model should answer
one question that comes up there: which files must change for this?

## How we tested

The questions came from fixes that had already been merged. A script took 12 of them, six in TypeScript and six in
Rust, by rules that we list under "Details". The model got the message of the fix without its prefix, and a copy of the
code as it stood just before. It had to find where the behaviour lives and name at most five existing source files, the
likeliest first. The message never named a file that was part of the answer.

The answer was the source files that the real fix had changed. Style sheets, manifests and documents were not counted.

We tried `claude-haiku-5-5` at effort `medium` and `high`, and `claude-sonnet-5-6` and `claude-opus-5-6` at `medium`.
Each answered every question once, in a new session without a person at the keyboard. That makes 48 runs, and none was
dropped. The models could read and search files and do nothing else. We had set no mark that a model had to reach, or
did not record one.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Code 2.1.355, on 2026-12-22 from 21:55 to 22:01 KST.
Five sessions ran at a time, beside other work, and we did not read the load. Costs are what Claude Code reported.

## What we found

Haiku at `high` and Sonnet found the same number of files. They differ in how much else they named, and in cost. Each
row adds up the 12 questions. A file counts as found when it belongs to the answer, and every other file that the
model named is outside it. The time is for one question:

| Model and effort | Files found, of 23 | Files named | Outside the answer | First file right, of 12 | Cost of all 12 | Mean time |
|---|---|---|---|---|---|---|
| Haiku `medium` | 18 | 41 | 23 | 9 | $0.173 | 29.6 s |
| Haiku `high` | 20 | 42 | 22 | 10 | $0.471 | 41.9 s |
| Sonnet `medium` | 20 | 27 | 7 | 11 | $1.600 | 18.4 s |
| Opus `medium` | 22 | 26 | 4 | 12 | $3.043 | 12.5 s |

A file outside the answer is not always a wrong one. Some were part of the real fix: 2 for Haiku `medium`, 3 for Haiku
`high`, 3 for Sonnet and 1 for Opus. They are manifests, a lock file and a style sheet. Our answer leaves such files
out. The models' copies did not hold them either, so the models named them without having seen them there.

### One question where Haiku found nothing

Question 5 came from a fix to a small animated scene. Its message says that a bar ran through the letters of a line
and now has to pass under them. The table counts the files that each named for it:

| | Files named | Right |
|---|---|---|
| The real fix | 2 | 2 |
| Haiku, at `medium` and at `high` | 5 each | 0 |
| Sonnet and Opus | 3 each | 2 |

Haiku had named the code of another animation, the film on our download page. At `medium` it also missed question 7
completely.

It was not always behind. On question 6, Haiku found all three files at both efforts, while Sonnet and Opus found the
same two.

### One question that cost more than the rest together

Question 10 made two thirds of the cost of Haiku at `high`: $0.317 of $0.471. That run had opened both right files by its
12th tool call, and then made 59 more calls. We do not know why it went on.

## What we changed

Nothing. The result is one input to the choice of models. Another is a second experiment, which repeats real fixes and
was still running when we wrote this.

## What this does not show

- How much the result varies. With one run for each question, the tie at 20, or the two files by which Opus leads, could
  be chance.
- Whether a file outside the answer was wrong. A file that would also have worked counts against the model.
- What a wrong name costs. Another agent opens the named files and pays for it, and we did not measure that.
- How our own lookup agent does. We did not use its instructions.
- How the models handle a vague request. These texts were written by someone who already knew the fix.
- Exact speed, because the sessions overlapped with each other and with other work.
- A clean separation of the questions. Two Haiku runs each searched once across the copies made for other questions, and
  some of those were newer. The run at `medium` on question 7 still found nothing. The run at `high` on question 10 had
  already opened both right files.
- Anything beyond twelve questions, one repository and one machine. We wrote the code, the rules that picked the
  questions, and the scripts.

## Details

### How the questions were picked

A script read the commits of the main branch from the 21 days to 2026-12-22, without merges. It kept a commit when all
of this was true:

- Its subject starts with `fix(scope)`, and the scope does not start with `ci`, `e2e`, `release`, `test` or `docs`.
- It changed one to four `.ts`, `.tsx` or `.rs` files of the app, all TypeScript or all Rust. Added and deleted files,
  and paths with "test" in them, were not counted.
- Its body has 180 to 900 characters, no `.ts`, `.tsx` or `.rs` file name, and no path of three or more parts.
- Neither subject nor body contains the name of a counted file.

That left 401 fixes in TypeScript and 117 in Rust. From each list, newest first, the script took six at even intervals.

### What the models could see

The copy held the source code, the architecture document and the instructions for agents: 5,527 to 6,821 files, tests
included, without the Git® history. The models had the tools `Read`, `Grep` and `Glob`, no project settings and no MCP
servers. They could not read the real repository or the answers. They were told not to guess from names alone, to
change nothing and to name no tests. Each question had a limit of $3, which no run reached.

### Results by language

"All found" counts the questions with every file found. "First right" counts the answers whose first file was correct.

| Model and effort | Language | Questions | Files to find | Found | Named | All found | First right | Cost | Mean time | Mean turns |
|---|---|---|---|---|---|---|---|---|---|---|
| Haiku `medium` | TypeScript | 6 | 10 | 8 | 18 | 5 | 4 | $0.086 | 26.4 s | 14.0 |
| Haiku `medium` | Rust | 6 | 13 | 10 | 23 | 3 | 5 | $0.086 | 32.7 s | 18.8 |
| Haiku `medium` | both | 12 | 23 | 18 | 41 | 8 | 9 | $0.173 | 29.6 s | 16.4 |
| Haiku `high` | TypeScript | 6 | 10 | 8 | 20 | 5 | 4 | $0.088 | 32.9 s | 14.0 |
| Haiku `high` | Rust | 6 | 13 | 12 | 22 | 5 | 6 | $0.383 | 50.8 s | 25.0 |
| Haiku `high` | both | 12 | 23 | 20 | 42 | 10 | 10 | $0.471 | 41.9 s | 19.5 |
| Sonnet `medium` | TypeScript | 6 | 10 | 9 | 11 | 5 | 5 | $0.889 | 19.1 s | 11.8 |
| Sonnet `medium` | Rust | 6 | 13 | 11 | 16 | 4 | 6 | $0.711 | 17.7 s | 10.8 |
| Sonnet `medium` | both | 12 | 23 | 20 | 27 | 9 | 11 | $1.600 | 18.4 s | 11.3 |
| Opus `medium` | TypeScript | 6 | 10 | 9 | 10 | 5 | 6 | $1.574 | 12.7 s | 9.7 |
| Opus `medium` | Rust | 6 | 13 | 13 | 16 | 6 | 6 | $1.469 | 12.3 s | 8.7 |
| Opus `medium` | both | 12 | 23 | 22 | 26 | 11 | 12 | $3.043 | 12.5 s | 9.2 |

### Spread over the questions

| Model and effort | Median cost of a question (range) | Median time (range) |
|---|---|---|
| Haiku `medium` | $0.011 ($0.005 to $0.036) | 21 s (9 to 81) |
| Haiku `high` | $0.015 ($0.003 to $0.317) | 30 s (12 to 157) |
| Sonnet `medium` | $0.136 ($0.036 to $0.265) | 17 s (6 to 38) |
| Opus `medium` | $0.216 ($0.077 to $0.504) | 12 s (6 to 21) |

### Every run

Each cell gives the files found of the files named, then cost, time and turns.

| # | Fix | To find | Haiku `medium` | Haiku `high` | Sonnet `medium` | Opus `medium` |
|---|---|---|---|---|---|---|
| 1 | `161398a19c` ts | 1 | 1 of 2; $0.019; 28 s; 14 | 1 of 2; $0.016; 43 s; 12 | 1 of 2; $0.133; 17 s; 10 | 1 of 1; $0.219; 13 s; 10 |
| 2 | `fc3f2fa3e2` ts | 1 | 1 of 1; $0.008; 14 s; 9 | 1 of 2; $0.014; 31 s; 13 | 1 of 1; $0.265; 21 s; 12 | 1 of 1; $0.429; 11 s; 8 |
| 3 | `2aeba17f28` ts | 2 | 2 of 3; $0.007; 14 s; 10 | 2 of 5; $0.013; 29 s; 13 | 2 of 2; $0.094; 10 s; 6 | 2 of 2; $0.260; 9 s; 7 |
| 4 | `6eee849c43` ts | 1 | 1 of 2; $0.005; 9 s; 6 | 1 of 2; $0.006; 15 s; 8 | 1 of 1; $0.092; 10 s; 6 | 1 of 1; $0.142; 7 s; 5 |
| 5 | `414205ddea` ts | 2 | 0 of 5; $0.036; 67 s; 26 | 0 of 5; $0.022; 41 s; 16 | 2 of 3; $0.166; 32 s; 19 | 2 of 3; $0.324; 21 s; 15 |
| 6 | `b6f7007136` ts | 3 | 3 of 5; $0.012; 25 s; 19 | 3 of 4; $0.017; 39 s; 22 | 2 of 2; $0.139; 24 s; 18 | 2 of 2; $0.200; 16 s; 13 |
| 7 | `54d7ec1188` rs | 1 | 0 of 5; $0.017; 47 s; 25 | 1 of 1; $0.028; 61 s; 30 | 1 of 1; $0.131; 38 s; 19 | 1 of 1; $0.212; 14 s; 9 |
| 8 | `57c149c666` rs | 3 | 2 of 3; $0.010; 19 s; 12 | 2 of 5; $0.012; 25 s; 13 | 2 of 4; $0.155; 15 s; 10 | 3 of 5; $0.380; 11 s; 8 |
| 9 | `fdf7c9ce68` rs | 3 | 2 of 3; $0.011; 23 s; 14 | 3 of 5; $0.015; 28 s; 17 | 2 of 2; $0.185; 17 s; 11 | 3 of 4; $0.504; 17 s; 11 |
| 10 | `897aeeff50` rs | 2 | 2 of 4; $0.035; 81 s; 45 | 2 of 5; $0.317; 157 s; 72 | 2 of 3; $0.138; 23 s; 16 | 2 of 2; $0.172; 15 s; 12 |
| 11 | `8cc2656c78` rs | 3 | 3 of 5; $0.007; 14 s; 10 | 3 of 5; $0.008; 22 s; 12 | 3 of 5; $0.067; 7 s; 5 | 3 of 3; $0.123; 11 s; 8 |
| 12 | `952a8e9814` rs | 1 | 1 of 3; $0.006; 12 s; 7 | 1 of 1; $0.003; 12 s; 6 | 1 of 1; $0.036; 6 s; 4 | 1 of 1; $0.077; 6 s; 4 |

## Sources

- The scripts that picked the questions and ran the models, and the sheet of every figure, generated from the 48 result
  files. Running the choice again gave the same 401, 117 and 12. They are not public.
- The same result files, for the medians, the ranges and the files outside the answer.
- The transcripts of the 48 sessions, for the tool calls and the searches outside a copy. They are not public.
- The Git history, for what each fix changed and, in 414205ddea, what its message says.
- The account of the main session that ran the test: five sessions at a time, beside other work.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.

Reworded (2027-01-02): the first version is in the repository's history.
