---
title: "Guardrails group name: 2 of 3 pass, none saw read-only"
doc_type: experiment
status: historical
area: naming
id: 2026-12-20-guardrails-skip-asking-name-test
date: 2026-12-20
subjects:
  - Harness Guardrails tab
  - Settings that skip asking
method: five-second-test
metrics:
  arms: 3
  runs_per_arm: 1
  passes: 2
  fails: 1
  read_only_recognized: 0
verdict: adopted
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4759
  - decision 4923bef1-637d-4cd8-babb-76d253515366 (in PR 4759)
  - docs/specs/2026-12-20-harness-guardrail-rows.md (in PR 4759)
  - docs/records/changes/2026-12-20-harness-settings-that-skip-asking-1ed01c53-5c2b-496d-ac38-a745e0dd6c63.md
---

# Guardrails group name: 2 of 3 pass, none saw read-only

## Question

What should the first group in the Harness Guardrails tab be called, so a
reader with no context knows what it shows, when to open it and whether it can
be changed there? Two of three names passed on what and when, in one run each;
the drafted name failed on the count beside it. No reader, 0 of 3, could tell
that the rows are read-only.

## Why it mattered

The group lists the Claude Code settings that let an agent act without asking
first. Its moment is an agent that ran without asking, or a check of how far
auto-execution reaches. A reader who thinks the rows are switches, or that the
count is a filter, misreads what Atlas did with their files.

## Method

Each arm was one fresh general-purpose agent, given the labels only, with no
files and no tools, and asked for three sentences: what the group shows, when
one would open it, and whether the settings can be changed there. The prompt
was in Korean; this post gives each Korean label by its English gloss.

The prompt showed the Guardrails tab, its title glossed as what blocks, asks or
lets it skip asking before it runs, and three groups: the candidate name,
"Permission rules" and "Blocking hooks". Beside the first group stood the count
glossed "2 of 11". The three candidates:

- **Arm A**, the recommended name, glossed "Settings that skip asking".
- **Arm B**, the runner-up, glossed "Settings that decide whether to ask".
- **Arm C**, the drafted name, glossed "What runs without asking", kept as a
  control.

Each verdict is the one the lead recorded for the reader's answer.

Environment: each reader ran on a Claude Sonnet model; the lead's record
gives neither the model version nor any setting beyond the ones above. With
no files or tools, we believe the machine and the commit do not affect the
reading. Runs: one per arm, 3 in total, before PR #4759 landed on 2026-12-20.

## Results

| Arm | What it shows | The count | When to open | Editable there? | Verdict |
|---|---|---|---|---|---|
| A | Settings that make Claude Code or Codex skip confirmation (auto-approve, allow lists) | 2 of 11 candidates on | An agent ran without asking; checking auto-execution scope | Could not tell (low confidence) | Pass on what and when |
| B | Settings deciding whether to ask | 2 differ from default, or are on | It asks too often, or runs without asking | Could not tell | Pass |
| C | A list of already-allowed actions | 2 of 11 shown, a filter | Not recorded | Could not tell | Fail on the count |

Arm B passed, but its reader also framed the group around an agent that asks
too often, which is farther from the moment the group serves. Arm C's reader
took the count as a filter on the list, not as how many settings are on.

All three readers missed that the rows are read-only.

## What we changed

PR #4759 shipped arm A's name, in English "Settings that skip asking", with
decision 4923bef1, a spec and a change record. The verdict is adopted.

Because no reader saw the rows as read-only, the shipped lead sentence says
Atlas reads these settings from the user's files and changes none of them.

The shipped slice reads 4 settings, not the 11 the prompt showed, so in the
lead's record the Korean heading reads "2 of 4" (the English string is
`{on} of {count} skip asking`).

## What it does not show

- **One run per arm.** Each name was read once by one reader; there is no
  variance.
- **One model.** Every reader was the same Sonnet model.
- **Agents, not people.** The readers were language models, not the people
  who use Atlas.
- **Labels without the screen.** No reader saw the rendered rows, so the
  read-only finding may differ once the rows and the new lead sentence are on
  screen; that was not retested.
- **The shipped count differs from the tested one.** Readers saw "2 of 11";
  the product shows "2 of 4". How readers take the shipped count is not
  measured.
- **The author built what was measured.** The verdicts come from the lead,
  whose team also built the group.

## Sources

- The lead session's name-test transcripts, summarized in the
  lead's record of the runs for this post: every reading, count reading and
  verdict.
- [PR #4759](https://github.com/wlsdks/ontology-atlas/pull/4759): the group,
  its lead sentence, the 4 settings, decision 4923bef1, the spec and the
  change record.
- [Experiments tab name: 2 of 3 labels read right](2026-12-20-harness-experiments-tab-name-test.md),
  the same method on the same day.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
