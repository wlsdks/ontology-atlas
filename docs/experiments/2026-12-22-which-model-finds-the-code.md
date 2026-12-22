---
title: Cheap lookups find the code but name extra files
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

# Cheap lookups find the code but name extra files

## Question

Which model should answer "which files must change for this?" On 12 past fixes
that changed 23 files, Claude Haiku 5.5 at `high` found 20 for $0.47, and
Claude Sonnet 5.6 at `medium` found 20 for $1.60. Haiku also named 22 files
outside the answer, Sonnet 7. Claude Opus 5.6 at `medium` found 22, named 4
outside it, and cost $3.04. With one run per question, this ranks no model.

## Why it mattered

Leads and builders look code up constantly. Turns that read or search were 42%
of `implementer` cost in our
[two-week count](2026-12-22-where-the-agents-cost-goes.md).

## Method

**Choosing the questions.** A script read the main branch's non-merge commits
of the 21 days to 2026-12-22, and kept a commit when all of these held:

- Its subject starts with `fix(scope)`, and the scope does not start with
  `ci`, `e2e`, `release`, `test` or `docs`.
- It modified one to four `.ts`, `.tsx` or `.rs` files under `src/` or
  `src-tauri/`, all TypeScript or all Rust. Added and deleted files, and paths
  containing "test", were not counted.
- Its body has 180 to 900 characters, no `.ts`, `.tsx` or `.rs` file name and
  no path of three or more parts.
- Neither subject nor body contains the name of a counted file.

That left 401 TypeScript and 117 Rust fixes. From each list, newest first, the
script took six at even intervals.

**The answer** is the counted files. Other files the fix changed, such as
stylesheets, manifests and documents, are not in it.

**What each model got:**

- The commit's subject without its prefix, and its body.
- The instruction to find where the behaviour lives, not to guess from names
  alone, to change nothing, and to name at most five existing source files,
  likeliest first, no tests.
- A copy of the tree at the fix's parent commit: `src/`, the source and crates
  of `src-tauri/`, the architecture document and `AGENTS.md`; 5,527 to 6,821
  files, tests included, no Git® history.
- `Read`, `Grep` and `Glob` only. No project settings, no MCP servers, and
  reads of the real repository and of the answers denied.
- A limit of $3 per question, which no run reached.

**Arms:** `claude-haiku-5-5` at `medium` and `high`, `claude-sonnet-5-6` and
`claude-opus-5-6` at `medium`. Each answered every question once, in a new
headless session: 48 runs, none dropped. Costs are what the tool reported.

**Environment:** one Apple M5 Pro Mac, macOS 27.2.1, Claude Code 2.1.355,
2026-12-22, 21:55 to 22:01 KST. Five sessions ran at a time beside other work.
Load was not read.

## Results

| Arm | Kind | Questions | Files to find | Found | Named | All found | First right | Cost | Mean time | Mean turns |
|---|---|---|---|---|---|---|---|---|---|---|
| Haiku `medium` | TypeScript | 6 | 10 | 8 | 18 | 5 | 4 | $0.086 | 26.4 s | 14.0 |
| Haiku `medium` | Rust | 6 | 13 | 10 | 23 | 3 | 5 | $0.086 | 32.7 s | 18.8 |
| Haiku `medium` | **all** | 12 | 23 | **18** | 41 | 8 | 9 | **$0.173** | 29.6 s | 16.4 |
| Haiku `high` | TypeScript | 6 | 10 | 8 | 20 | 5 | 4 | $0.088 | 32.9 s | 14.0 |
| Haiku `high` | Rust | 6 | 13 | 12 | 22 | 5 | 6 | $0.383 | 50.8 s | 25.0 |
| Haiku `high` | **all** | 12 | 23 | **20** | 42 | 10 | 10 | **$0.471** | 41.9 s | 19.5 |
| Sonnet `medium` | TypeScript | 6 | 10 | 9 | 11 | 5 | 5 | $0.889 | 19.1 s | 11.8 |
| Sonnet `medium` | Rust | 6 | 13 | 11 | 16 | 4 | 6 | $0.711 | 17.7 s | 10.8 |
| Sonnet `medium` | **all** | 12 | 23 | **20** | 27 | 9 | 11 | **$1.600** | 18.4 s | 11.3 |
| Opus `medium` | TypeScript | 6 | 10 | 9 | 10 | 5 | 6 | $1.574 | 12.7 s | 9.7 |
| Opus `medium` | Rust | 6 | 13 | 13 | 16 | 6 | 6 | $1.469 | 12.3 s | 8.7 |
| Opus `medium` | **all** | 12 | 23 | **22** | 26 | 11 | 12 | **$3.043** | 12.5 s | 9.2 |

"All found" counts questions with every file found; "first right" counts
answers whose first file was correct.

| Per question | Median cost (range) | Median time (range) | Files outside the answer |
|---|---|---|---|
| Haiku `medium` | $0.011 ($0.005 to $0.036) | 21 s (9 to 81) | 23 |
| Haiku `high` | $0.015 ($0.003 to $0.317) | 30 s (12 to 157) | 22 |
| Sonnet `medium` | $0.136 ($0.036 to $0.265) | 17 s (6 to 38) | 7 |
| Opus `medium` | $0.216 ($0.077 to $0.504) | 12 s (6 to 21) | 4 |

Each cell below gives files found of files named; cost; time; turns.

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

**On question 5 both Haiku arms named five files and none was right.** The
words describe an animated bar. Haiku named the download page's film code;
Sonnet and Opus found both files. Haiku `medium` also missed question 7 whole.

**Haiku was not always behind.** On question 6 both its arms found all three
files; Sonnet and Opus found the same two.

**One run made two thirds of Haiku `high`'s cost:** question 10, $0.317 of
$0.471. It had opened both right files by its 12th tool call, then made 59
more.

**Some files outside the answer were in the real fix:** 2 for Haiku `medium`,
3 for Haiku `high`, 3 for Sonnet, 1 for Opus. They are manifests, a lock file
and a stylesheet, which the answer leaves out and the copies did not hold.

## What we changed

Nothing: no agent's model changed on this evidence. It is input for the model
split that a second experiment, a replay of real fixes still running, also
informs.

## What it does not show

- **Variance.** One run per question and arm. Haiku `high` and Sonnet both at
  20, or Opus two files ahead, could be chance.
- **Whether a file outside the answer was wrong.** The answer is what the fix
  changed; a file that would also have worked counts against the model.
- **What a wrong name costs.** The lead who opens the named files pays for it,
  and we did not measure that.
- **Our real lookup agent.** The `repo-inspector` brief was not used.
- **Vague requests.** These descriptions were written once the fix was
  known.
- **Exact speed.** Sessions overlapped with each other and other work.
- **Full isolation.** Two Haiku runs each searched once across the other
  questions' copies, some of them newer. `medium` on question 7 still found
  nothing; `high` on question 10 had already opened both right files.
- Twelve questions, one repository, one machine; we wrote the code, the
  questions' filters and the scripts.

## Sources

- The scripts that chose the questions and ran the models, and the sheet of
  every figure generated from the 48 result files. Rerunning the choice gave
  the same 401, 117 and 12.
- Computed from the same result files: medians, ranges and files outside the
  answer.
- The 48 session transcripts: tool calls and searches outside a copy.
- Git history: what each fix changed.
- The lead's account: five sessions at a time, beside other work.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.
