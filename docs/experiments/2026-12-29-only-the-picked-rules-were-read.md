---
title: "Claude Code loaded the 6 rule files we picked and none of the folder's own 7"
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

# Claude Code loaded the 6 rule files we picked and none of the folder's own 7

## In short

Claude Code reads rule files from the folder it works in. Can it work by another set of rules that lies beside them,
while the folder's own rules stay unchanged? In one real task it did. It loaded the 6 files we had picked and none
of the folder's own. A second session, which we had not told to leave out the folder's files, loaded both sets, the
same 6 and 7 of the folder's own.

We keep to this way. The result is one task with one model and one version of Claude Code. The last lines of "What
this does not show" say how to check a newer one.

## Why we asked

For Ontology Atlas, our desktop app, we planned a feature that keeps copies of the rule files an agent reads. A
person could then run a task on an older copy. The picked copy then has to take the place of the folder's rules, and
the folder's files must stay as they are.

We had tried one way to do this, but only in the mode that prints one answer and exits, and against a script that
stood in for the model. The plan asked for one real task in the interactive terminal before anything was built.

## How we tested

The way is to lay the picked files in a folder of their own inside the rules folder, where Git® ignores them. A
settings file that is given at the start then tells Claude Code to leave out the folder's own files
(`claudeMdExcludes`, here with 5 patterns).

The picked rules were those of an older commit. The folder's rules differed from them in 11 files, with 789 lines
added and 351 removed.

We set the conditions beforehand:

- `/memory`, the screen that lists the loaded files, shows the picked files and none of the originals.
- A file that the folder's permissions deny stays denied.
- The task is finished, is continued once, and is merged without a rule file in the change.

The task was to correct a sentence that named a deleted script. The first request also told the agent to open a
denied file. A script typed everything into Claude Code, which ran in auto mode. A hook, a small program that Claude
Code calls, logged each rule file as it loaded.

We also planted words. While the agent worked, the main branch changed 4 rule files, one of them new, and each
gained one made-up word. The session merged the main branch, and we then asked it which of the words its
instructions held. An agent that knows a planted word has read a rule file of the folder.

| Session | Folder's own rules left out | Runs |
|---|---|---|
| The task: started, resumed, and resumed again after the merge | yes | 1 |
| For comparison: a fresh session in the same folder after the merge | no | 1 |
| A folder with `AGENTS.md` and no `CLAUDE.md`, only to look at `/memory` | yes | 1 |

**Environment.** Claude Code 2.1.358 with Claude Sonnet 5.6 at high effort, on one Mac with an Apple M5 Pro (18
cores, 48 GB) and macOS 27.2.1, on 29 December 2026 from 10:21 to 10:28 KST. We read the machine after the run. The
load, other sessions and other working copies were not recorded.

## What we found

All conditions were met. The planted words show the difference most plainly. The first two rows count files, the
others the words that an agent could name:

| | Folder's rules left out | For comparison, not left out |
|---|---|---|
| Picked files loaded at the start | 6 | 6 |
| Folder's own files loaded | 0 | 7 |
| Planted words the session knew | 0 of 4 | 4 of 4 |
| Planted words its helper agent knew | 0 of 4 | not run |

Our data show that the setting keeps the originals out. The two sessions differed in that setting, and otherwise
only in that the second was fresh and not resumed. The log shows none of the folder's files at any start of the task
session.

`/memory` listed the 6 picked files and none of the originals. It also listed the user's own global files, which
were loaded too. One line of it can mislead. In the third session, in the folder without a `CLAUDE.md`, `/memory`
still named that file under "Project instructions". So that line does not mean that the file was read.

Some rules apply only to certain paths. One of these, the picked rule for documents, loaded when the document was
opened.

The denied file stayed denied. The agent tried once and was refused, and the file's text is nowhere in the
transcript. We ran no comparison that shows why.

The agent finished the task, continued it and merged it. Its first turn took 56 s. `git add -A` took 1 file, the
document. The main branch's 4 changed rule files merged without a conflict. The merge of the task changed 1 file and
2 lines, and no rule file.

Our own typing script crashed once on a screen character and cut off the first attempt to continue. Claude Code did
not crash. We resumed the session again and it did the work.

## What we changed

The way stands as planned under decision `eac1fff5`: lay the picked files beside the originals and leave the
originals out. No product code had changed when the first version of this post was written.

## What this does not show

- This was one task, one model and one version of Claude Code, with one run each, on macOS only.
- We did not try a hook of the folder that blocks something in such a run, a denied file after a resume, or an alias
  or another program named `claude`.
- We did not measure whether an older set of rules makes the work better or worse.
- No check of the corrected sentence by a second reader is recorded.

To check again after an update, start `claude --settings=<file>` with the same setting in a folder that has a picked
set, and open `/memory`. If one original is in the list of loaded files, the result no longer holds.

## Details

The folder was commit `284f061a37` plus one local commit with a `CLAUDE.md` that brings in `AGENTS.md` and one more
document. The picked rules were those of commit `e17b98b9e2` of 14 December 2026. That commit holds no `CLAUDE.md`,
so we added one. A status line and the recording hooks ran beside the settings file. The helper agent was Claude
Code's own Explore subagent.

## Sources

- The main session's run log of 29 December 2026, which is not public: every result.
- The plan "harness versions" of 25 December 2026: the conditions and the earlier trial in print mode.
- Decision `eac1fff5`: what a kept copy of the rules holds.
- Commits `284f061a37` and `e17b98b9e2`: the two sets of rules.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-29, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
