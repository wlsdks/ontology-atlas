---
title: An agent filled a stale map and lost true claims
doc_type: experiment
status: historical
area: product
id: 2026-12-25-agents-fill-a-stale-map
date: 2026-12-25
subjects:
  - map conversation request
  - Code analysis panel
method: trial
metrics:
  arms: 2
  runs_per_arm: 2
  runs: 4
  judges: 1
  concepts_in_folder: 75
  missing_features_wanted: 7
  missing_features_found_with_titles_mean: 7
  missing_features_found_without_titles_mean: 7
  concepts_deleted: 0
  true_claims_lost_with_titles_run_1: 3
  true_claims_lost_with_titles_run_2: 6
  true_claims_lost_without_titles_run_1: 11
  true_claims_lost_without_titles_run_2: 11
  false_statements_with_titles_run_1: 3
  false_statements_with_titles_run_2: 3
  false_statements_without_titles_run_1: 1
  false_statements_without_titles_run_2: 4
  cost_usd: 23.29
  cost_usd_map_build: 7.06
verdict: rejected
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
  models: "map-runs: claude-opus-5-6 default; judge: claude-opus-5-6 unrecorded"
  ci_runner: none
  base_commit: "82b64c525cd66d949f0fec8a0109ef6fb42ebc83"
links:
  - docs/experiments/2026-12-25-workarounds-on-a-strangers-repository.md
---

# An agent filled a stale map and lost true claims

## Question

Does one written request make an agent add the features a months-old map misses, without harming the map? It
added them: 7 of 7 in each of four runs, for $5.69 to $6.05 a run. It also harmed the map: each run lost 3 to
11 claims that were still true, and wrote 1 to 4 false statements.

## Why it mattered

The map's Code analysis panel says that later code is not counted, and offers no next step. We were deciding
whether to add a button that sends this request.

## Method

1. **Input.** usememos/memos (MIT) at `82b64c525`, with the 75-concept map an agent had drawn at `a9fcd459f`
   (2026-07-13). A concept is one Markdown note that cites code lines. We rebuilt the map by replaying the
   recorded writes; every write that had succeeded did so again.
2. **Request.** Read what was merged since; for each new ability no concept describes, add a capability or
   extend the one it belongs to; cite the deciding lines; delete nothing.
3. **Arms.** Two runs got the request plus 24 `feat` titles whose added files no concept cites. Two, the
   baseline, got the request alone. All else was the same.
4. **Marks, fixed before the runs.** An arm averages 5 of 7 named features; no concept deleted; no earlier
   citation lost; at most $7.06 a run, the cost of the whole first map. The titles would join the request if
   they found 2 or more features extra.
5. **Judge.** One agent compared unlabelled copies with the July map and the code. It was not told which runs
   had the titles.

Environment: 2026-12-25, 11:16 to 11:38 KST, two runs at a time, Claude Code 2.1.358 (judge: 2.1.357), map
server 2.17.13. Pre-approved tools: the map's own, `Read`, `Grep`, `Glob` and `git log`, `show` and `diff`.
Other read-only commands such as `cat` also ran; file-editing tools were off. Effort was left at its default.
The repository holds 1,569 files. Hardware was read afterwards; `none` means not recorded or unused.

## Results

| | Titles 1 | Titles 2 | Alone 1 | Alone 2 |
|---|---|---|---|---|
| Features found, of 7 | 7 | 7 | 7 | 7 |
| Concepts deleted | 0 | 0 | 0 | 0 |
| New notes | 19 | 20 | 18 | 17 |
| July notes edited, of 75 | 26 | 26 | 31 | 30 |
| True July claims or citations lost | 3 | 6 | 11 | 11 |
| False statements found | 3 | 3 | 1 | 4 |
| Cost, USD | 5.71 | 5.69 | 5.84 | 6.05 |
| Minutes | 6.3 | 7.3 | 7.4 | 7.4 |

Costs and minutes are rounded. The citation mark failed in both arms; the others passed.

**What was lost.** A citation moved to where its code now lives was not a loss. Of the 31 losses, 4 still
stand in another note. One run turned two true July statements false.

**Where it was lost (shown).** All 31 losses, and 10 of the 11 false statements, are in July notes the run
edited. One of those 10 repeats a July error.

**Why (likely).** The request also asks to extend existing concepts. That fits, but does not prove the cause:
a July claim can only be lost from a July note, and no run was limited to adding. Whether an add-only request
would pass is unknown.

**The titles.** They found no extra feature. One of the seven, exporting memos, is not among the 24 titles, and
all four runs found it. The runs with titles edited fewer July notes and lost fewer claims (3 and 6, against 11
and 11). Two runs an arm cannot tell that from chance: undecided.

## What we changed

- The button is not built.
- Neither rule for detecting missing features is built for this purpose: the title rule, right on 12 of 15 rows
  in an earlier check (mark: 16 of 20), and new words in file names, which missed two of these seven.

## What it does not show

- **Other repositories.** One repository, one map, two runs an arm.
- **Which arm finds more.** Every run hit the ceiling of seven, and we chose the seven.
- **A second opinion.** One judge, the same model as the runs, read code and ran nothing.
- **All the false statements.** The 30 sentences checked per run are a floor, and their split between new and
  old notes was not recorded.
- **The original map.** The replayed one has different UIDs.

The result holds for this request, model and map server. Repeating the runs and the judging with no true
claim lost would show it no longer does.

## Sources

- `plan-new-feature.md`: marks, title threshold, both detection rules.
- `req.txt` and the four `.prompt` files: request and titles. `run.sh`: tools and cost limit.
- The four run logs `a1`, `a2` (titles), `b1`, `b2` (alone): cost, time, versions.
- `judge4.json`: features, losses, false statements.
- `harm.py`: deleted and new notes. The four map copies' diffs: edited notes, places of the losses.
- `map-run.jsonl`: the first map's cost. The lead's transcript: the replay and the judge's brief.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
