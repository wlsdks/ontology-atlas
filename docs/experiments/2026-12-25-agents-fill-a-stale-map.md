---
title: Asked to fill gaps in an old code map, an agent found all 7 but lost true claims each time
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

# Asked to fill gaps in an old code map, an agent found all 7 but lost true claims each time

## In short

A map of a codebase falls behind when the code moves on. We tested whether one written request makes an agent add the
missing features without harming what the map already says. The agent added all 7 features we looked for, in each of
four runs, for $5.69 to $6.05 a run. It also harmed the map every time: a run lost 3 to 11 claims that were still true
and wrote 1 to 4 false statements.

We were deciding about a button that sends this request, and we did not build it. The result comes from one repository
and one map, and a single agent judged it.

## Why we asked

Ontology Atlas, our desktop app, shows a codebase as a map that people and AI agents keep together. The map is a
folder of Markdown notes, one for each concept, and each note cites the lines of code it describes.

A map that is months old can miss what was merged since. The app's panel for code analysis says that later code
is not counted, and it offers no next step. We were deciding whether to add a button that asks an agent to fill the
gaps.

## How we tested

The input was usememos/memos, an open-source repository under the MIT licence with 1,569 files. An agent had drawn
a map of it with 75 concepts at commit `a9fcd459f` of 2026-07-13. We gave agents that map, together with the later
code at `82b64c525`.

The request asked the agent to read what had been merged since. For each new ability that no concept describes, it
should add a concept or extend the one the ability belongs to, and cite the lines that decide it. It should delete
nothing.

Two runs got only this request. Two others also got a list of 24 titles of changes marked `feat`, whose new files no
concept cites. Everything else was the same.

We fixed the marks before the runs, for each pair:

- It finds on average at least 5 of 7 features that we had named.
- It deletes no concept.
- It loses no earlier citation.
- A run costs at most $7.06, which is what the whole first map had cost.

The list of titles would join the request if it brought 2 or more extra features.

A separate agent then compared the four results, without labels, with the July map and the code. It was not told
which runs had the titles.

**Environment.** Claude Code 2.1.358 (2.1.357 for the judge) with `claude-opus-5-6`, and version 2.17.13 of the server
through which the agents read and write the map. The four runs kept the default effort. The effort of the judge was
not recorded. The runs took place on 2026-12-25 from 11:16 to 11:38 KST, two at a time, on a Mac with an Apple M5 Pro
(18 cores, 48 GB) and macOS 27.2.1. We read the hardware afterwards and did not record the load.

## What we found

Every run met the marks for features, deletions and cost. Both pairs failed the mark for citations. In the table, each
column is one run. A claim is a statement in a note, a citation is the line of code it names, and July notes are those
of the old map. The first three rows hold what was gained and what was harmed:

| | With titles, run 1 | With titles, run 2 | Request only, run 1 | Request only, run 2 |
|---|---|---|---|---|
| Features found, of 7 | 7 | 7 | 7 | 7 |
| True July claims or citations lost | 3 | 6 | 11 | 11 |
| False statements found | 3 | 3 | 1 | 4 |
| New notes | 19 | 20 | 18 | 17 |
| July notes edited, of 75 | 26 | 26 | 31 | 30 |
| Cost, USD (rounded) | 5.71 | 5.69 | 5.84 | 6.05 |
| Minutes (rounded) | 6.3 | 7.3 | 7.4 | 7.4 |

No run deleted a concept.

A citation that moved to where its code now lives did not count as a loss. Of the 31 losses in all four runs, 4
still stand in another note. One run also turned two statements of July from true to false.

### Nearly all the harm sits in old notes that the agent edited

The comparison of the maps shows it: all 31 losses, and 10 of the 11 false statements, are in July notes that the run
had edited. One of those 10 repeats an error that the July map already had.

This is probably because the request also asks to extend existing concepts. The runs do not prove it. A July claim can
only be lost from a July note, and no run was limited to adding new ones. We do not know whether a request that only
adds would pass.

### The list of titles brought no extra feature

One of the seven features, exporting memos, is not among the 24 titles, and all four runs found it. The runs with the
titles edited fewer July notes and lost fewer claims, 3 and 6 against 11 and 11. Two runs each cannot tell that
from chance, so this stays undecided.

## What we changed

We did not build the button. We also did not build, for this purpose, either of two rules that were to detect
missing features. Their results are under "Details".

## What this does not show

- This was one repository and one map, with two runs for each form of the request.
- One judge, the same model as the agents it judged, read the code and ran nothing.
- We cannot say which form of the request finds more. Every run found all seven, and we had chosen the seven.
- There may be more false statements. The judge checked 30 sentences a run, and we did not record how those were
  split between new and old notes.
- The map was rebuilt from its recorded writes. Its concepts have other internal identifiers than the original.

The result holds for this request, this model and this version of the map server. It would no longer hold if the same
runs, judged in the same way, lost no true claim.

## Details

The rule that reads titles had been right on 12 of the 15 rows it was tried on in an earlier check, where the mark was
16 of 20. The rule that looks for new words in file names missed two of these seven features.

To get the map of July back, we replayed its recorded writes. Every write that had succeeded did so again.

The agents could use the map's own tools, `Read`, `Grep`, `Glob` and `git log`, `show` and `diff` without asking.
Other commands that only read, such as `cat`, also ran. Tools that edit files were off.

## Sources

None of these files is public.

- `plan-new-feature.md`: the marks, the threshold for the titles and both rules for detecting features.
- `req.txt` and the four `.prompt` files: the request and the titles. `run.sh`: the tools and the cost limit.
- The logs of the four runs, `a1` and `a2` with titles, `b1` and `b2` without: cost, time and versions.
- `judge4.json`: features, losses and false statements.
- `harm.py`: deleted and new notes. The differences between the four copies of the map: edited notes and the places
  of the losses.
- `map-run.jsonl`: the cost of the first map. The transcript of the main session, the agent that ran the test: the
  replay and the judge's instructions.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
