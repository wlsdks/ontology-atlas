---
title: The map did not help an agent find files
doc_type: experiment
status: historical
area: product
id: 2026-12-24-does-the-map-help-an-agent-find-files
date: 2026-12-24
subjects:
  - ontology map
  - MCP read tools
method: trial
metrics:
  tasks: 12
  arms: 2
  runs_per_arm: 1
  recall_with_map_mean: 0.641
  recall_without_map_mean: 0.612
  precision_with_map_mean: 0.540
  precision_without_map_mean: 0.616
  cost_usd_with_map_mean: 0.141
  cost_usd_without_map_mean: 0.092
  cost_ratio_with_map: 1.54
  cost_usd_map_build: 7.32
verdict: rejected
environment:
  cpu_cores: none
  performance_cores: none
  memory_gb: none
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: none
  os: none
  node: none
  pnpm: none
  rustc: none
  models: "finder: sonnet unrecorded; map-builder: claude-opus-5-6 unrecorded"
  ci_runner: none
  base_commit: "21cff7a727e2a4bca1e08772c8290b4f8543d2b9"
links:
  - docs/specs/2026-12-24-after-the-feature-review.md
  - docs/experiments/2026-12-24-marking-concepts-on-a-strangers-repository.md
---

# The map did not help an agent find files

## Question

Does giving an agent our map help it find the files a task needs? No. Over 12 tasks it found 64% of the
files with the map and 61% without, a difference this test cannot tell from chance. With the map it cost
more on every task: $0.141 on average against $0.092, or 1.54 times.

## Why it mattered

We wanted a measurement before claiming that agents work better with the map.

## Method

The code was Documenso, a public repository, as it stood on 2026-07-12, with
[a map built for it](2026-12-24-marking-concepts-on-a-strangers-repository.md). A seeded draw took 12 later
feature and fix commits that edited 2 to 15 product files existing at that date.

The agent saw only the commit's title. It had to list, without editing, up to 10 existing files the change
would need. The right answer was the files the real commit edited.

- **Without the map:** file reading and search tools.
- **With the map:** the same tools, plus the map's read-only tools and an instruction to use the map first.

Same model, settings, code version and prompt otherwise; six runs at a time, one run per task and arm.

**The mark was written before any run.** The map helps if mean recall (the share of right files found) rises
by 0.10, or cost falls 20% with recall at most 0.03 lower. It harms if recall falls by 0.10, or cost rises
20% without that gain in recall. Anything else shows no difference.

Environment: 2026-12-24; the results were saved at 11:00 KST. The model was Claude Sonnet, called by the alias `sonnet`;
its version and effort were not recorded. Nor were hardware, system, tool versions or load, so those fields
say `none`. The commit in the frontmatter is Documenso's.

## Results

| Mean of 12 tasks (range) | With the map | Without |
|---|---|---|
| Right files found | 0.641 (0.20 to 1.00) | 0.612 (0.30 to 1.00) |
| Named files that were right | 0.540 (0.20 to 1.00) | 0.616 (0.25 to 1.00) |
| Cost | $0.141 ($0.077 to $0.228) | $0.092 ($0.041 to $0.202) |
| Time | 19.8 s (11.4 to 32.1) | 15.6 s (8.4 to 29.5) |

Median recall was 0.71 with the map and 0.60 without. Summed over all tasks, the map arm named 47 of the 87
right files and the other arm 46.

| Commit | Right files | Found with | Found without | Cost with | Cost without |
|---|---|---|---|---|---|
| `54befb596` | 13 | 0.80 | 0.70 | $0.179 | $0.061 |
| `e658cc581` | 4 | 1.00 | 1.00 | $0.133 | $0.065 |
| `5e8a43414` | 7 | 0.57 | 0.71 | $0.138 | $0.106 |
| `638e92d53` | 8 | 0.25 | 0.38 | $0.138 | $0.052 |
| `ba0dead96` | 11 | 0.20 | 0.30 | $0.228 | $0.173 |
| `68b9d2093` | 13 | 0.20 | 0.30 | $0.128 | $0.118 |
| `3cfdf7f76` | 3 | 0.67 | 0.33 | $0.134 | $0.041 |
| `05ffb3e32` | 2 | 0.50 | 0.50 | $0.203 | $0.202 |
| `73a8177a2` | 8 | 0.75 | 0.38 | $0.166 | $0.088 |
| `3c51932f0` | 11 | 1.00 | 1.00 | $0.096 | $0.085 |
| `0f29ba6bb` | 3 | 1.00 | 1.00 | $0.078 | $0.060 |
| `bc83d7e41` | 4 | 0.75 | 0.75 | $0.077 | $0.052 |

Above 10 right files, the share is of 10. The map did better on 3 tasks, worse on 4 and the same on 5. Without
its two largest gains the map arm would be behind; we did not look into why.

**Verdict by the mark: harm, through cost alone.** Recall rose 0.028, well under 0.10, and cost rose 54%,
well over 20%. Building the map cost another $7.32, not counted above.

## What we changed

Pull request #5051 records that no public sentence may claim agents work better with the map until a test
shows it. Whether the map helps with impact and design questions is listed there as a separate, open test.

## What it does not show

- **A small effect either way.** Twelve tasks, one run each. The per-task difference in recall ran from
  -0.14 to +0.38, so a true change of several points would not show.
- **How the map was used.** The saved results hold no tool calls, so we cannot say how much the map arm
  read it, or whether the instruction to start there caused the cost.
- **Other uses.** Finding files is what search already does well. Understanding, impact and review were not
  tested.
- **Other maps, models or repositories.** One of each.
- **That the right answer is complete.** A commit is one way to make a change; other files could be valid.

A change to the map's read tools is reason to run the same 12 tasks again.

## Sources

- `ab-bar.md`: the mark. `ab-prep.py` and `ab-tasks.json`: the draw and right files.
- `ab.py` and `ab-results.json`: prompts, settings and every figure in the tables, recomputed from the 24
  saved runs. `ab-check.py`: the cost ratio.
- `map-run.jsonl`: the cost of building the map.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
