---
title: Moving Needs input to the top of the rail did not separate it from Agents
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

## Question

After the rail was renamed (Needs input and Agents side by side), does
placing Needs input alone at the top, the way mail clients and agent inboxes
put an inbox first, stop readers from taking it and Agents for one place?

## Why it mattered

The second naming round found every reader of the Needs input slot naming the
Agents item as holding the same thing. The product-planner's follow-up slice
had two answers: links between the two pages, which ship either way, or also
moving Needs input to the top of the rail. Moving it reorders the code
folder's rail and needs a decision record, so it had to earn its place first.

## Method

Fresh model readers (`claude -p --model sonnet --tools "" --setting-sources ""`,
each from an empty folder, six at a time) read the round-two prompt unchanged,
in English and Korean, with one of two rails. Six readers per rail per
language, 24 in all. The question names the Needs input item by its number.

- Current order: Map, Harness, Domains, Wiki, a gap, then Needs input,
  Agents, Review, Git.
- Inbox first: Needs input, a gap, Map, Harness, Domains, Wiki, a gap, then
  Agents, Review, Git.

The pass line was fixed before the run: adopt the inbox-first order only if
its overlap with Agents is at most 1 of 6 in each language and the current
order's is at least 3 of 6 in either language. Overlap means the third
question's answer names Agents as holding the same thing.

## Results

| Rail | Overlap with Agents (en) | Overlap with Agents (ko) |
|---|---|---|
| Current order | 6 of 6 | 6 of 6 |
| Inbox first | 6 of 6 | 6 of 6 |

All 24 readers gave the same reason: an agent waiting for its person would
also appear in a list of agents. All 24 also mentioned Review in the same
answer, as an overlap or an unclear boundary for changes waiting on
approval. The current order replicated round two, and the inbox-first order failed its line by five readers per language.

## What we changed

The rail keeps its order. The overlap comes from meaning, not position, so
the follow-up slice makes the two pages point at each other instead: the
Agents page's count of waiting sessions reads "Needs input N" and opens that
page, and each waiting card's state opens its session there.

## What it does not show

- Model readers, not developers; six per cell, so one reader moves a cell by
  a sixth.
- A text rail, not a capture: icons, the badge and the gap's size were not
  shown.
- It does not show that the links resolve the doubt. The planned check with
  three developers does that, and the planner's later option, a read-only
  Needs input group at the top of Agents, waits on it.

## Sources

- Reader prompts and answers: the session's working folder, not kept in the
  repository; the prompt is the one in
  [the round-two record](2026-12-20-rail-words-round-2-and-tree-tests.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.
