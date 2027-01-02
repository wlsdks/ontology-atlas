---
title: Our app put 36 of 41 workarounds in a public repository on the wrong part of its map
doc_type: experiment
status: historical
area: product
id: 2026-12-25-workarounds-on-a-strangers-repository
date: 2026-12-25
subjects:
  - Workarounds
  - file-to-concept rule
method: audit
metrics:
  judges: 1
  concepts_in_folder: 75
  workarounds_counted_before: 41
  workarounds_counted_after: 23
  workarounds_wrong_concept_before: 36
  workarounds_wrong_concept_after: 0
  workarounds_on_concept_after: 5
  workarounds_off_map_before: 0
  workarounds_off_map_after: 18
  workarounds_in_generated_files_before: 18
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
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "289ccdfd0bba4629c5976a8f440ab6ef2d770d2c"
links:
  - https://github.com/wlsdks/ontology-atlas/pull/5171
  - docs/specs/2026-12-19-weeds-lens.md
  - docs/experiments/2026-12-24-marking-concepts-on-a-strangers-repository.md
---

# Our app put 36 of 41 workarounds in a public repository on the wrong part of its map

## In short

Our app counts workarounds, which are pieces of code that put a problem off instead of fixing its cause, and shows
each line on the part of the map it belongs to. We wanted to know whether it picks the right part in a repository that
is not ours. It did not: 36 of 41 lines stood on an unrelated one. We changed the rule, and the AI model that judged
them then found none misplaced.

That does not mean that the lines now stand where they belong. Only 5 of the 23 lines still counted are on a part of
the map, and the other 18 are shown as off it. The judge also wrote the repair.

## Why we asked

Ontology Atlas is our desktop app. It draws a codebase as a map of concepts, each a note about one thing the code
does. On its screen for workarounds, a person can send an agent to fix those of one concept. If the lines stand on the
wrong concept, the agent goes to the wrong code.

The rule that places the lines had been written around the folders of our own repository.

## How we tested

The input was usememos/memos, an open-source repository under the MIT licence, with its web code as of 2026-12-24. An
agent had built a map of it with 75 concepts from the code of July.

An AI model was the judge. It was the agent of our main session, which talks with the person and hands out work. It
opened the folder in the app, listed all 41 lines with the app's own counter and compared each file with its concept.
We then changed the rule. A small program ran the old and the new rule over the same 41 lines and over our own
repository. Last, the same model opened the folder in an app built with the change.

Each step ran once. We compared only with our own earlier rule, on the same machine, code and map.

**Environment.** 2026-12-25, 01:07 to 01:37 KST, on a Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1. The
model was `claude-opus-5-6` in Claude Code 2.1.357. The hardware and the tool versions were read later that day, and
the load was not recorded.

## What we found

The old rule put 28 of the 41 lines on a single concept. The new rule takes every wrong line off and puts none of them
on a better concept. The columns count lines. The last one has 23 and not 41, because the changed app no longer counts
the 18 lines in generated files:

| Place on the map | Old rule, 41 lines | New rule, the same 41 | In the app afterwards, 23 lines |
|---|---|---|---|
| Browse memos on a map | 28 | 0 | 0 |
| Style tags | 6 | 0 | 0 |
| Compose in the editor | 5 | 5 | 5 |
| Filter memos | 2 | 0 | 0 |
| Off the map | 0 | 36 | 18 |

The judge called the 28, the 6 and the 2 wrong, and the 5 right. So the screen names fewer wrong concepts, and it does
not name more right ones.

In our own repository both rules gave the same answer, 118 lines in 47 places. Our own code had not shown the
fault.

### Why 28 lines stood on one concept

Our data show this cause. Seven concepts of the map share one part, the web client. The file that stands for it lies
directly in the root of the source folder. The old rule let that file claim everything below the root, and the concept
whose name came first took it all. One file in `lib` and one in `hooks` claimed their neighbours in the same way,
which gave the 6 and the 2.

Of the 28 lines, 18 should not have been counted at all. They turned lint rules off at the top of protobuf files that
a program had generated.

One of the 36 is open to argument, and so is one file among the 5. Both are under "Details", and the figures stay as they
were judged.

## What we changed

Pull request #5171, commit c09db4e2f5, changed the rule. Tests hold each point:

- A file that lies directly in a source root, or in a folder that only sorts files by kind, speaks for itself alone.
- The concept that names a file wins. After it comes the one whose folder holds the file most closely.
- A part that several concepts share keeps its own files.
- Generated files are not counted.

## What this does not show

- We do not know what a person would say. One model wrote the repair and judged the lines, and it knew which rule had
  given each answer.
- This is one repository with one map, and its faults shaped the new rule.
- Nobody checked the 18 lines off the map against all 75 concepts. Some of them may belong to one.
- The map was five months behind the code. The file that "Browse memos on a map" names is gone.
- We judged only the places. Whether the counted lines are workarounds is open, and the counter does not read the
  project's Go code.

The result holds while the rule works from file paths. A stronger test would use another repository with a current map.
Someone who knows the code would name the concept of each line, or none, before seeing the app's answer.

## Details

We found two judgments that are open to argument while we wrote this post:

- `useMapMemos.ts` loads the memos for a screen with a map. The judge called its place under "Browse memos on a map"
  wrong, and the new rule puts it off the map. If it does belong there, 35 lines were wrong before, and the new rule
  loses a right one.
- `useAudioRecorder.ts` stands on "Compose in the editor". The map also has "Record a voice note", which names that
  file at the place it had in July. The file has moved since, so the rule cannot match it.

## Sources

The files and screenshots are not public.

- `memos-lived.txt`: the 41 lines and the 18 generated files.
- `r-memos-old.txt` and `r-memos-new.txt`: the first two columns. `r-self-old.txt` and `r-self-new.txt`: our own
  repository.
- `own-memos-old.tsv`: the seven concepts that share the client file.
- Screenshots `m1` and `b1-weeds`: the app before (41 lines; 28, 6, 5 and 2) and after (23 lines, 18 off the map).
- `findings.md`, commit c09db4e2f5 and pull request #5171: 36 of 41. The transcript of the main session: 0 after the
  change, the times, the model and its effort.
- The files of the map and the code of the repository: the 75 concepts and the two open judgments.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
