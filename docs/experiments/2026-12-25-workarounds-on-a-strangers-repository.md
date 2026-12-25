---
title: 36 of 41 workarounds sat on the wrong concept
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

# 36 of 41 workarounds sat on the wrong concept

## Question

Workarounds counts code that puts a problem off instead of fixing its cause, and shows each line on the
concept it belongs to. Does it pick the right concept in a repository that is not ours? It did not: 36 of 41
lines stood on an unrelated concept. After a change to the rule the same judge found none misplaced, but
only 5 of the 23 lines still counted stand on a concept. The other 18 are shown as off the map.

## Why it mattered

The screen offers to send an agent to fix a concept's workarounds. A wrong place sends it to the wrong
code. The rule had been written around our own folder layout.

## Method

1. **Input.** usememos/memos (MIT) with its web code as of 2026-12-24, and a map of 75 concepts that an agent
   had built from the July code.
2. **Before.** The lead, a model, opened the folder in the app, listed all 41 lines with the app's own counter
   and compared each file with its concept.
3. **Same lines, both rules.** A small program ran both rules over those 41 lines and over our own
   repository.
4. **After.** The lead opened the same folder in an app built with the change.

Each step ran once. The baseline is our earlier rule on the same machine, code and map.

Environment: 2026-12-25, 01:07 to 01:37 KST. The lead ran in Claude Code 2.1.357. Hardware and tool versions
were read later that day; `none` means not recorded or unused.

## Results

| Place | Old rule, 41 lines | New rule, same 41 | App after, 23 lines |
|---|---|---|---|
| Browse memos on a map | 28 | 0 | 0 |
| Style tags | 6 | 0 | 0 |
| Compose in the editor | 5 | 5 | 5 |
| Filter memos | 2 | 0 | 0 |
| Off the map | 0 | 36 | 18 |

The judge called the 28, 6 and 2 wrong and the 5 right.

**Why 28 on one concept (shown).** Seven capabilities share one element, the web client, whose file lies
straight in the source root. The old rule let that file claim everything below the root, and the first
capability by name took it. One file in `lib` and one in `hooks` claimed their neighbours the
same way: the 6 and the 2.

**Generated files (shown).** 18 of the 41 lines, all among the 28, turned lint rules off at the top of
generated protobuf files.

**What the new rule did.** It took 36 lines off concepts and put none on a better one. The screen names
fewer wrong concepts, not more right ones.

**On our own repository** both rules gave the same answer: 118 lines in 47 places.

**Two calls are open to argument**, found while writing. The figures stay as judged.

- `useMapMemos.ts` loads the memos for a map screen. The judge counted it as wrong under "Browse memos on a
  map", and the new rule puts it off the map. If it belongs to that concept, 35 were wrong before and the new
  rule loses a right line.
- `useAudioRecorder.ts` stands on "Compose in the editor". The map also has "Record a voice note", which
  names that file at the place it had in July. It has moved since, so the rule cannot match it.

## What we changed

Pull request #5171, commit `c09db4e2f5`:

- A file straight in a source root, or in a folder that only sorts files by kind, speaks for itself alone.
- The concept that names a file wins, then the one whose folder holds it most closely.
- An element that several capabilities share keeps its own files.
- Generated files are not counted.

Tests hold each of these.

## What it does not show

- **What a person would say.** One model wrote the fix and judged the lines, knowing which rule
  had given each answer.
- **Other repositories.** This is one repository with one map, and its faults shaped the new rule.
- **Whether the 18 lines off the map should be there.** Nobody checked each against all 75 concepts.
- **An up-to-date map.** The map was five months behind the code, and the file that "Browse memos on a
  map" names is gone.
- **Whether the counted lines are workarounds.** Only their places were judged. The
  counter does not read the project's Go code.

The result holds while the rule works from file paths. A stronger test: on another repository with
a current map, someone who knows the code names each line's concept, or none, before seeing the app's answer.

## Sources

- `memos-lived.txt`: the 41 lines and the 18 generated files.
- `r-memos-old.txt`, `r-memos-new.txt`: the first two columns. `r-self-old.txt`, `r-self-new.txt`: our own
  repository.
- `own-memos-old.tsv`: the seven capabilities that share the client file.
- Screenshots `m1` and `b1-weeds`: the app before (41; 28, 6, 5, 2) and after (23; 18 off the map).
- `findings.md`, commit `c09db4e2f5` and pull request #5171: 36 of 41. The lead's transcript: 0 after, times,
  model and effort.
- The map's files and the trial repository's code: the 75 concepts and the two open calls.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
