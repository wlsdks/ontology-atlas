---
title: Moving a menu item to the top did not stop AI readers from confusing it with another
doc_type: experiment
status: historical
area: naming
id: 2026-12-20-needs-input-rail-order-check
date: 2026-12-20
subjects:
  - app rail
  - Needs input
  - Agents
  - product-planner
method: five-second-test
metrics:
  readers: 24
  readers_per_variant_per_language: 6
  current_order_overlap_en: 6
  current_order_overlap_ko: 6
  inbox_first_overlap_en: 6
  inbox_first_overlap_ko: 6
  readers_also_mentioning_review: 24
verdict: rejected
links:
  - docs/experiments/2026-12-20-rail-words-round-2-and-tree-tests.md
  - docs/experiments/2026-12-20-user-facing-term-audit.md
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 4.18
  load_avg_1m_max: none
  concurrent_agent_sessions: 2
  worktrees: 8
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus unrecorded; product-planner: opus high; readers: sonnet default"
  ci_runner: none
  base_commit: "3aa67187bf7e657708cefee7c4a37f064a41e88e"
---

# Moving a menu item to the top did not stop AI readers from confusing it with another

## In short

Two items in our app's side menu, Needs input and Agents, had sounded like the same place to every AI reader we
asked about the first. Mail programs put the inbox on top, so we tried the same with Needs input and asked 24 new AI
readers. It made no difference. With the new order, 6 of 6 readers in English and 6 of 6 in Korean still said that
Agents holds the same thing, exactly as with the old order.

We left the menu as it was, and on 20 December linked the Agents page to Needs input (#4818), which already had a
link back. The readers were a language model that read the menu as text. We have not asked developers.

## Why we asked

In our app, a person hands work to AI agents. Needs input was the page with what waits for the person's answer, and
Agents was the page with the agents at work. The two names were new and stood side by side.

In our [test of names for the menu](2026-12-20-rail-words-round-2-and-tree-tests.md), every reader who was asked
about the Needs input item had said that Agents holds the same thing. The post on that test is about another item,
and says in its Details how far this result can be traced. Links between the two pages were planned in any case.
Moving Needs input to the top would be a bigger step, since it reorders the menu and needs a recorded decision, so
it had to show its worth first.

## How we tested

Each reader was a new session of the model Sonnet, started from an empty folder without tools and without our
settings. It saw the menu as a list of words, in English or in Korean, and was asked three questions about the Needs
input item, the same as in the earlier test. The third asks whether another item sounds as if it holds the same
thing. Naming Agents there counts as confusing the two.

| Order | The menu from top to bottom |
|---|---|
| Current | Map, Harness, Domains, Wiki, a gap, Needs input, Agents, Review, Git® |
| Needs input first | Needs input, a gap, Map, Harness, Domains, Wiki, a gap, Agents, Review, Git |

Six readers saw each order in each language, 24 in all.

We had fixed the mark before the run. The new order would be adopted only if at most 1 of 6 readers in each language
confused the two, and if at least 3 of 6 did so with the current order in one of the languages.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1. The readers ran with `claude -p
--model sonnet`, six at a time. The exact model version was not recorded.

## What we found

The new order missed its mark by five readers in each language. The current order gave the same result as in the
earlier test. The table counts the readers who said that Agents holds the same thing:

| Order | Confused with Agents, English | Confused with Agents, Korean |
|---|---|---|
| Current | 6 of 6 | 6 of 6 |
| Needs input first | 6 of 6 | 6 of 6 |

All 24 readers gave the same reason. An agent that waits for its person is also an agent, so it would appear in a
list of agents too.

In the same answer, all 24 also mentioned Review. To some it overlapped as well, to others the border was unclear
for changes that wait for approval.

## What we changed

The order of the menu stayed. Since the place made no difference, we take the confusion to come from what the two
names mean, and the next change therefore linked the pages (#4818). On the Agents page, the number of waiting
sessions carried the words "needs input" and opened the other page, and so did the state on each waiting card. On
the Needs input page, a waiting session already had a link back to Agents.

## What this does not show

- The readers were a language model and no developers. With six readers for each order and language, one reader
  moves a result by a sixth.
- They read a list of words. The icons, the number beside the item and the size of the gaps were not shown.
- We have not shown that the links clear up the doubt. A check with three developers was planned for that. We also
  had the idea to list the waiting agents at the top of the Agents page, without a way to answer them there. It was
  to be decided after that check.

## Sources

- The questions and the 24 answers, which are not public. The questions are those of the [earlier
  test](2026-12-20-rail-words-round-2-and-tree-tests.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.

Reworded (2027-01-02): the first version is in the repository's history.
