---
title: Two of three names for a settings list worked; no AI reader saw that it was read-only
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

# Two of three names for a settings list worked; no AI reader saw that it was read-only

## In short

Our app was to show which settings let an AI agent act without asking first. We tried three names for that list on
AI agents that had never seen the app, one agent for each name. Two names told the reader what the list shows and
when to open it. With the third, the reader misunderstood the number beside the name. None of the 3 readers could
tell that the settings can only be read there, and not changed.

We shipped the name "Settings that skip asking" and a sentence that says the app changes nothing. We did not test
whether that sentence helps, and each name was read only once.

## Why we asked

Suppose an AI agent has just run a command without asking, and the person wonders why. Some setting allowed it. Our
desktop app, Ontology Atlas, was to list those settings of Claude Code.

The app only reads these files. A person who takes the rows for switches, or the number beside the name for a
filter, misunderstands what the app did with their files.

## How we tested

Each of three fresh agents, without files or tools, saw the names on the page that was to hold the list, as plain
text in Korean. This post gives them in English. The page had a title, which said that it shows what blocks an
action, what asks first and what lets the agent skip asking. Below it stood three groups: the name we were testing,
"Permission rules" and "Blocking hooks". Beside the first group stood "2 of 11", which meant that 2 of 11 such
settings were on.

We asked what the group shows, when one would open it, and whether the settings can be changed there. The answer was
to have three sentences. The names were these:

- "Settings that skip asking", which the agent that writes the app's texts recommended.
- "Settings that decide whether to ask", its second choice.
- "What runs without asking", the name in our draft. We kept it for comparison.

The main session judged each answer.

**Environment.** All readers ran on a Claude Sonnet model. The exact version and other settings were not recorded.
We believe that the machine and the commit do not matter here, since the readers had no files.

## What we found

The first two names passed, and the one from our draft failed because of the number:

| Name | What the group shows | What "2 of 11" means | When to open it | Judged |
|---|---|---|---|---|
| "Settings that skip asking" | Settings that make Claude Code or Codex skip the confirmation | 2 of 11 are on | An agent ran something without asking, or one wants to know how far that goes | Pass |
| "Settings that decide whether to ask" | Settings that decide whether the agent asks | 2 are on, or differ from the default | The agent asks too often, or runs without asking | Pass |
| "What runs without asking" | A list of actions that are already allowed | 2 of 11 are shown, as by a filter | Not noted | Fail |

The second name passed but led its reader a little away from the purpose. The reader also thought of an agent that
asks too often, and the list is for one that did not ask.

When we asked whether the settings can be changed there, all three readers said that they could not tell, the first
of them with low confidence. The names say nothing about it.

## What we changed

The list shipped as "Settings that skip asking" (#4759, with decision 4923bef1). Since no reader saw that it is
read-only, we added a sentence at the top. It says that the app reads these settings from the user's files and
changes none of them.

The first version showed 4 settings, and not the 11 of the test. In Korean the line therefore read "2 of 4".

## What this does not show

- Each name was read once, by the same model. We cannot say how much the answers would vary.
- The readers were language models, and the people who use the app may read the names differently.
- Nobody saw the rows on a screen. There, with the new sentence, it may be plain that they cannot be changed. We did
  not test that.
- The readers saw "2 of 11", and the app showed "2 of 4". How people read the shipped number was not tested.
- The main session judged the answers, and its own helpers had built the list.

## Sources

- The main session's notes on the 3 runs, with every answer and verdict. They are not public.
- [#4759](https://github.com/wlsdks/ontology-atlas/pull/4759): the list, its first sentence, the 4 settings,
  decision 4923bef1, the spec and the change record. It was merged on 20 December 2026, after the runs.
- A [test of the same kind](2026-12-20-harness-experiments-tab-name-test.md) on the same day, for the name of a tab.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
