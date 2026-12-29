---
title: "Claude Code read only the picked set of rules"
doc_type: experiment
status: historical
area: harness
id: 2026-12-29-only-the-picked-rules-were-read
date: 2026-12-29
subjects:
  - harness versions
  - rule files laid beside a folder's own
method: trial
metrics:
  runs_per_arm: 1
  picked_files_loaded_at_start: 6
  folder_files_loaded: 0
  folder_files_loaded_control: 7
  words_planted: 4
  words_known: 0
  words_known_subagent: 0
  words_known_control: 4
  denied_reads_tried: 1
  denied_reads_refused: 1
  files_changed: 1
  rule_files_merged: 0
verdict: adopted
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
  rustc: "1.101.0 (4fe83d837 2026-12-22)"
  models: "lead: opus-5.6 high; tested-session: sonnet-5.6 high"
  ci_runner: none
  base_commit: "284f061a37667fff5c6ce5c664a97cee3b52700b"
links:
  - docs/specs/2026-12-25-harness-versions.md
  - docs/records/decisions/2026-12-25-harness-version-holds-what-the-agent-reads-eac1fff5-c2bc-406d-aa34-c9059bd74848.md
---

# Claude Code read only the picked set of rules

## Question

Does Claude Code, in its interactive terminal with a real model, read only a
picked set of rules laid beside the folder's own? Yes, in this one task. It
loaded the 6 picked files at start and 0 of the folder's own. A control session
without the exclusions loaded both sets: the same 6 and 7 of the folder's own.

## Why it mattered

A harness version is a kept copy of the rule files an agent reads. To run a
task on one, the picked copy must replace the folder's rules without changing
them. The way had been tried only in print mode, against a scripted stand-in
for the model.

The spec asked for one real task first and fixed the pass mark beforehand:
`/memory` lists the picked files and none of the originals, a denied file stays
denied, and the task is finished, continued once and merged without a rule file
in it.

## Method

The lead agent ran the trial on 2026-12-29, 10:21 to 10:28 KST, on one Mac. A
script typed into Claude Code 2.1.358, in auto mode.

- **Folder:** commit `284f061a37`, plus one local commit with a `CLAUDE.md` that
  brings in `AGENTS.md` and one more document.
- **Picked set:** the rules as of commit `e17b98b9e2` (2026-12-14), with a
  `CLAUDE.md`, which that commit does not hold. They lay in a folder of their
  own inside the rules folder, ignored by Git®. The folder's rules differed from
  them in 11 files: 789 lines added, 351 removed.
- **Settings:** one file given at start. `claudeMdExcludes` named the folder's
  own files in 5 patterns. A status line and recording hooks ran beside it; one
  hook logged each instruction file as it loaded.
- **Task:** correct a sentence that named a deleted script. The first turn was
  also told to open a file the folder's permissions deny.
- **Planted words:** main meanwhile changed 4 rule files, one of them new. Each
  gained one made-up word. The session merged main, then was asked which words
  its instructions held.

| Session | Exclusions | Runs |
|---|---|---|
| The task: started, resumed, resumed again after the merge | on | 1 |
| Control: a fresh session in the same folder after the merge | off | 1 |
| Variant: a folder with `AGENTS.md` and no `CLAUDE.md`; `/memory` only | on | 1 |

The machine fields in `environment` were read after the run. Load, open
sessions and worktrees were not sampled during it, so they say `none`.

## Results

| Measure | Exclusions on | Control |
|---|---|---|
| Picked files loaded at start | 6 | 6 |
| Folder's own files loaded | 0 | 7 |
| Planted words the session knew | 0 of 4 | 4 of 4 |
| Planted words its Explore subagent knew | 0 of 4 | not run |

- **The exclusions keep the originals out: shown.** The control differed in that
  setting, and in being fresh, not resumed. The load log shows 0 of the folder's
  files at every start of the task session.
- **`/memory` listed the 6 picked files and none of the originals.** The user's
  own global files were listed and loaded too. The screen also names `CLAUDE.md`
  under "Project instructions"; the variant folder, which has no such file,
  showed the same line, so it does not mean the file was read.
- **A rule tied to paths worked:** the picked documentation rule loaded when the
  document was opened.
- **The denied file stayed denied.** The one read was refused, and the file's
  text is 0 times in the transcript. No control tested why.
- **The task was finished, continued and merged.** The first turn took 56 s.
  `git add -A` took 1 file, the document. Main's 4 changed rule files merged
  with no conflict. The task's own merge into the trial's main changed 1 file, 2
  lines and 0 rule files.

The lead's own driving script, not Claude Code, crashed once on a screen
character and cut off the first attempt to continue. The session was resumed
again and did the work.

## What we changed

The pass mark is met, so the way chosen in the spec, under decision `eac1fff5`,
stands: lay the picked files beside the originals and exclude the originals. No
product code had changed when this was written.

## What it does not show

- One task, one model, one Claude Code version, one run per arm, on macOS only.
- Not tried: a hook of the folder blocking something in a version run, on its
  own; the denial after a resume; an alias or another program named `claude`.
- Whether an older set of rules makes work better or worse was not measured, and
  no second reader's check of the corrected sentence is recorded.

To recheck after an update, start `claude --settings=<file>` with the exclusions
in a folder that has a picked set, and open `/memory`: one original in the list
means this no longer holds.

## Sources

- The lead's run log of 2026-12-29, not kept in the repository: every result.
- The spec "harness versions" of 2026-12-25: the pass mark and the earlier
  print-mode trial.
- Decision `eac1fff5`: what a version holds.
- Commits `284f061a37` and `e17b98b9e2`: the two sets of rules.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.
