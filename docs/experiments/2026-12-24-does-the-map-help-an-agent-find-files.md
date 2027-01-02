---
title: Our code map did not help an AI agent find files, and a task cost 1.54 times as much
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

# Our code map did not help an AI agent find files, and a task cost 1.54 times as much

## In short

Our app keeps a map of a codebase, and we wanted to know whether an AI agent with that map is better at finding the files
that a task needs. It was not. Over 12 tasks, with one run each, the agent found 64% of the right files with the map and
61% without. This test cannot tell that difference from chance. The cost did differ: with the map every task cost more,
$0.141 on average against $0.092.

So we do not claim in public that agents work better with the map. This was one map, one model and one repository, and we
did not test other uses, such as seeing what a change affects.

## Why we asked

The app is Ontology Atlas, and people and AI agents keep the map in it together. The map says what the parts of the
code do and how they depend on each other. We wanted a measurement before we claimed that an agent works better with
such a map.

## How we tested

We did not use our own code. We took a public repository that is not ours, a web application, as it stood on 2026-07-12,
and [a map that an agent had built for it](2026-12-24-marking-concepts-on-a-strangers-repository.md). From the later
commits that add a feature or fix a bug, a draw with a fixed seed took 12. Each had edited 2 to 15 product files that
already existed on that date.

The agent saw only the title of the commit. It had to list up to 10 existing files that the change would need, and to edit
nothing. The right answer was the files that the real commit had edited.

Each task ran once in each of two ways:

- **Without the map:** the agent had tools to read and search files.
- **With the map:** it had the same tools and also the map's tools for reading, and was told to use the map first.

Everything else was the same: the model, the settings, the version of the code and the rest of the prompt.

We wrote down what would count before the first run. The map helps if the average share of right files rises by 0.10, or if
the cost falls by 20% while that share drops by at most 0.03. It harms if the share falls by 0.10, or if the cost rises by
20% without that gain. Anything else is no difference.

**Environment.** The runs were on 2026-12-24, six at a time, and the results were saved at 11:00 KST. The model was
Claude Sonnet, called by the name `sonnet`. We did not record its version, its effort setting, the hardware, the
system, the versions of the tools or the load. The repository is named under "Sources", with the commit that we used.

## What we found

By our mark, the map did harm, and only through the cost. The share of right files rose by 0.028, far less than 0.10.
The cost rose by 54%, to 1.54 times as much, far more than 20%. Both were worked out before the figures in the table
were rounded. The table gives the average of the 12 tasks and, in brackets, the lowest and the highest:

| Average of 12 tasks (range) | With the map | Without |
|---|---|---|
| Share of the right files that it found | 0.641 (0.20 to 1.00) | 0.612 (0.30 to 1.00) |
| Share of the named files that were right | 0.540 (0.20 to 1.00) | 0.616 (0.25 to 1.00) |
| Cost | $0.141 ($0.077 to $0.228) | $0.092 ($0.041 to $0.202) |
| Time | 19.8 s (11.4 to 32.1) | 15.6 s (8.4 to 29.5) |

Over all tasks together, the agent named 47 of the 87 right files with the map and 46 without. Building the map had cost
another $7.32, which these figures leave out.

The average hides large differences between the tasks. With the map the agent did better on 3 tasks, worse on 4 and
the same on 5. These three show the range. Where a commit has more than 10 right files, the share is of 10, because
the agent could name no more. The cost is for one run:

| Commit | Right files | Share found with the map | Share found without | Cost with | Cost without |
|---|---|---|---|---|---|
| `73a8177a2` | 8 | 0.75 | 0.38 | $0.166 | $0.088 |
| `3c51932f0` | 11 | 1.00 | 1.00 | $0.096 | $0.085 |
| `5e8a43414` | 7 | 0.57 | 0.71 | $0.138 | $0.106 |

Without its two largest gains, the map would be behind. We did not look into why those two tasks went so well.

## What we changed

Pull request #5051 records that no public sentence may claim that agents work better with the map until a test shows it. It
also lists the open test: whether the map helps with questions about design and about what a change affects.

## What this does not show

- A small effect in either direction. There were twelve tasks with one run each, and the difference on a single task
  ran from -0.14 to +0.38. A true change of several points would not show.
- How the agent used the map. The saved results hold no tool calls. We cannot say how much it read the map, or whether the
  instruction to start there caused the cost.
- Other uses of the map. Finding files is what search already does well. We did not test understanding, impact or review.
- Other maps, models or repositories. We had one of each.
- That the right answer is complete. A commit is one way to make a change, and other files could be right too.

If the map's tools for reading change, the same 12 tasks should be run again.

## Details

All 12 tasks. Where a commit has more than 10 right files, the share is of 10, because the agent could name no more.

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

The median share of right files was 0.71 with the map and 0.60 without.

## Sources

These files are in our local archive, which is not public:

- `ab-bar.md`, for the mark that we set. `ab-prep.py` and `ab-tasks.json`, for the draw and the right files.
- `ab.py` and `ab-results.json`, for the prompts, the settings and every figure in the tables. We computed them again from
  the 24 saved runs. `ab-check.py`, for the ratio of the costs.
- `map-run.jsonl`, for the cost of building the map.

The repository is github.com/documenso/documenso, at commit `21cff7a727`. Its license is the GNU Affero General Public
License, except for one folder under a commercial license. This post copies none of its code or text, and it does not
judge its quality.

Pull request #5051 is public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
