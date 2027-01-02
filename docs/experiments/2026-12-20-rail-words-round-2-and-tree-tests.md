---
title: All 42 AI readers took two menu items for the same place, with each of 7 names we tried
doc_type: experiment
status: historical
area: naming
id: 2026-12-20-rail-words-round-2-and-tree-tests
date: 2026-12-20
subjects:
  - app rail
  - Harness
  - Agents
  - Needs input
  - Review
  - product-planner
method: five-second-test
metrics:
  naming_round_readers: 150
  slot_two_readers: 42
  slot_two_overlap_with_agents: 42
  tree_test_readers: 72
  tree_test_readers_per_option: 12
  tree_test_options: 6
  setup_task_correct_harness_options: 12
  setup_task_correct_control: 11
  ko_component_loanword_titles: 128959
  ko_component_native_titles: 299
  ko_review_loanword_titles: 87402
  ko_review_native_titles: 23510
verdict: adopted
links:
  - docs/experiments/2026-12-20-user-facing-term-audit.md
  - decision 31719ca2
  - decision 3c3c2560
  - decision 420f0dea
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
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus unrecorded; product-planner: opus high; readers: sonnet default"
  ci_runner: none
  base_commit: none
---

# All 42 AI readers took two menu items for the same place, with each of 7 names we tried

## In short

Our app's side menu had the items Harness and Agents, and we looked for a name for the first that sets
them apart. None of 7 names did. All 42 AI readers said that Agents sounds like the same thing. We also asked where a
reader would go to install a coding agent. With that setup under Harness, 12 of 12 went there first in each of five
menus. In the menu we had then, where it was the item Agents, 11 of 12 found it.

We moved the setup there, and back the next day, although no menu passed its test. In each, readers mixed up two
items, and one task went wrong. All readers were a language model.

## Why we asked

Harness was the screen for what guides and checks the AI agents in a codebase, such as rules and CI. Agents was the
screen where a person installs an agent and picks its model. An [earlier check of our
words](2026-12-20-user-facing-term-audit.md) had found many terms used inconsistently. It had also found two things
that its post does not report. The menu's words for agents overlapped, and some Korean labels followed a software
maker's translations where Korean developers use the English word.

The menu is the first thing a new user meets, so we wanted figures before we renamed anything in it.

## How we tested

**Names.** 150 readers took part, 6 for each name we considered. Each read the menu as a list of words, in English
or Korean, with one item renamed. It then said what that item holds, what it does not hold, and whether another item
sounds as if it holds the same thing. For Harness there were 7 names, 3 English and 4 Korean, with the one in use then
in each language among them. That made 42 readers, each with one name. The others judged names for other items of
the menu. The first version of this post did not report their answers, so they are missing here too, but for one
result told in Details.

**Menus.** Two tests had 36 readers each, 12 for each menu, half of them in English and half in Korean. A reader saw
a whole menu with its tabs and named the item it would open first for each of 6 tasks, or 9 in the second test. One
task was to install Codex and choose its model. The first test compared two new menus with the old one, and the
second compared three new ones. In the old menu, two more items were about agents: "Agent sessions", by its name the
page of running agents, and "Needs input", the page of decisions that wait for the person. All five new menus had
the setup as the first tab of Harness.

The rules for passing and the right answers were written down before the readers ran. The main session, which also
handed out the work, scored the menu tests.

**Words in use.** We counted the titles of issues and pull requests on GitHub that contain a Korean word, on
2026-12-20, and compared words of the same meaning.

**Environment.** Each reader was a new session of the model Sonnet without tools, started from an empty folder
(`claude -p --model sonnet --tools ""`). The exact model version was not recorded. The tests ran on a Mac with an
Apple M5 Pro and macOS 27.2.1.

## What we found

### No name kept Harness and Agents apart

Whichever name stood in the place of Harness, all its readers pointed to Agents as holding the same thing, 42 of 42
in all. No name passed. Since the name made no difference, we take the cause to be the plain word "Agents" beside
it.

### Readers looked for the setup under Harness

For the task of installing Codex and choosing its model, every new menu sent its readers to the right place. The
table counts the readers whose first choice was right:

| Menu | Readers who were right |
|---|---|
| Each of the five with the setup under Harness | 12 of 12, under Harness |
| The old one, with a separate Agents item | 11 of 12, under Agents |

One reader is no real difference. What the result shows is that the move does not hide the setup.

### The new menus removed some mix-ups and kept others

With the old menu, 8 of 12 readers took "Agent sessions" and "Agents" for one place, and 5 of 12 took "Needs input"
and "Agent sessions" for one. Neither pair exists in the two new menus of that test.

No menu passed, for two reasons. To pass, at most 2 of 12 readers might mix up any two items, and every menu had a
pair above that. One task also went wrong with all of them. Which one was not recorded. In the first test it was
probably the task that asks what a change affects, where our own right answer was arguably wrong, as told below. In
the second test, about 10 of 12 readers of one menu took two tabs for the same place, the one with work to review
and the one with changes not yet committed. Of the 12 readers of each menu, 2 to 4 mixed up the tab for hooks and
CI, under its Korean name, with the item Automations.

### Korean developers write the English words

In titles on GitHub, the English word in Korean letters is more common than the native Korean one:

| Meaning | English word in Korean letters | Native Korean word |
|---|---|---|
| Component | 128,959 titles | 299 titles |
| Review | 87,402 titles | 23,510 titles |

## What we changed

On 2026-12-20 the setup became the first tab of Harness when a codebase is open, and every pointer to it said "Agent
setup" (decision 31719ca2). The page of running agents was called Agents, and the page of decisions that wait for
the person was called Needs input (decision 3c3c2560). The setup went back to Agents the next day, because the
maintainer, a developer too, had looked for it there first and ruled that it does not belong to Harness (decision
efb93f30). Needs input later became "Needs you" (decision 6dbe4b61). In Korean, the app took over the developers'
words for the kinds of things on the map and for Review (decision 420f0dea).

## What this does not show

- All readers were the model Sonnet, and they read words, not a picture of the app. Six readers for each name and
  language are few. In the second menu test, 12 readers did 9 tasks with each menu. With two of the menus they were
  right 102 and 101 times, which is a tie.
- In the test of names, every reader answered in Korean, those of the English menu too, because our own settings
  reached them. They still saw only English labels. The menu tests kept those settings out.
- One of our right answers was arguably wrong. We had said that a reader should open Review to see what a change
  affects, and 35 of 36 opened Map, which does show that.
- The counts on GitHub find a word anywhere in a title, which inflates common words. Some Korean titles of 2026 were
  written by agents.

## Details

The first menu test had the options A, B and the old menu, the second A1, A2 and B1. The tie is between B1 (102) and
A2 (101), and the menu with about 10 of 12 was B1. The menu tests added `--setting-sources ""` to the command, which
keeps our settings out.

The same test also tried names for the page that was named Needs input after it. Every reader of those named Agents
as holding the same thing, as a [later test](2026-12-20-needs-input-rail-order-check.md) says. Decision 3c3c2560
gives this as 18 of 18. The first version of this post did not hold that figure, and we have not traced it.

For the Korean word for a capability, the Korean documentation of a large software maker uses the plain word for a
feature. Three Korean sites and one search statistic gave us no counts.

## Sources

- The scored answers of the 150 readers of names and of the 72 readers of menus, with the questions and the right
  answers, 2026-12-20. They are not public.
- The counts from GitHub's search (`gh api search/issues?q="term"+in:title`, `total_count`).
- Notes on Korean usage, from microsoft/vscode-loc and a page on domain analysis in the Korean Microsoft Learn
  (updated 2026-09). Velog, Tistory, OKKY and Google Trends gave no counts.
- Decisions 31719ca2, 3c3c2560, 420f0dea, efb93f30 and 6dbe4b61.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
