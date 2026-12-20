---
title: A second naming round and two tree tests moved agent setup into Harness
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

## Question

Which word in the rail's second slot, next to an Agents item, keeps readers from
taking the two for one place? Where does a developer look first to install a
coding agent, once setup can live in Harness? And which Korean words do
developers write for a component and for review?

## Why it mattered

The term audit ([earlier post](2026-12-20-user-facing-term-audit.md)) found the
rail's agent words overlapping and Korean labels that used Microsoft's
translated forms where developers write loanwords. A rail rename is first
contact, so it needed numbers first.

## Method

- **Naming round 2.** 150 model readers, 6 per candidate label, each a fresh
  `claude -p --model sonnet --tools ""` from an empty folder. Each read a text
  rail in English or Korean with one slot changed and answered three questions:
  what the item holds, what it does not, and whether another item sounds like
  it holds the same thing. Pass rules were registered before the run. Slot 2
  (Harness) had 7 candidates, 3 English and 4 Korean with each language's
  control among them, 42 readers in all.
- **Tree tests S1 and S2.** 36 readers each, 12 per option (6 English, 6
  Korean), run as `claude -p --model sonnet --tools "" --setting-sources ""`
  so no global instruction reached them. Each saw a whole rail with its tabs and
  named the first item they would open for 6 tasks (S1) or 9 (S2); one task
  asked them to install Codex and pick its model. S1 tested options A, B and the
  current rail as control; S2 tested A1, A2 and B1. Every option except the
  control put Setup as Harness's first tab. Answers were scored by the lead
  against a pre-registered key.
- **Usage counts.** GitHub issue and pull request titles containing the quoted
  term (`gh api search/issues?q="term"+in:title`, `total_count`, 2026-12-20),
  same-sense pairs only.

## Results

- **Slot 2 overlapped Agents for every word: 42 of 42 readers** named the bare
  Agents item as holding the same thing, whichever word sat in slot 2. No
  candidate passed, so the overlap is in the neighbour, not in the word.
- **The setup task:** 12 of 12 first clicks went to Harness in each of the five
  options with Setup under Harness (A and B in S1; A1, A2 and B1 in S2), against
  11 of 12 to a separate Agents item in the control.
- **Overlaps the restructure removed:** in the S1 control, 8 of 12 readers took
  "Agent sessions" and "Agents" for one place and 5 of 12 "Needs input" and
  "Agent sessions"; neither pair exists in A or B.
- **Overlaps no option removed:** no option passed either tree test, since
  every one kept a pair above 2 of 12 and one task failed all. In S2, Review's
  To review tab and the uncommitted-changes tab were one place for about 10 of 12 B1
  readers; the Korean Hooks & CI word and Automations for 2 to 4 of 12 per
  option.
- **Korean words:** titles with the component loanword 128,959 against the
  native compound 299; the review loanword 87,402 against the native word
  23,510. Microsoft Learn's Korean writes "business capabilities" with the plain
  word for feature.

## What we changed

Setup became Harness's first tab on a codebase folder, and the setup screen is
named Agent setup wherever it is pointed to (decision 31719ca2). The work tile
became Agents and the decision screen Needs input (decision 3c3c2560). Korean
names kinds and the Review screen with the developers' words (decision
420f0dea).

## What it does not show

- The readers are one model, Sonnet, not people, and read a text rail, not a
  capture. 6 readers per cell is thin; a one-click margin, as between B1 (102)
  and A2 (101) in S2, is a tie.
- In naming round 2 every reader answered in Korean, the English arm included:
  the reader processes loaded the owner's global instructions. The English
  readers still saw only English labels. S1 and S2 excluded those settings.
- One S1 key was arguably wrong: 35 of 36 readers opened Map for a change's
  impact, which Atlas shows on the map, where the key said Review.
- Title counts are token matches, not phrase matches, and inflate generic
  words; a share of 2026 Korean titles is agent-written. Velog, Tistory, OKKY
  and Google Trends gave no counts.

## Sources

- Naming round 2: the lead's scored results and 150 prompts with their answers,
  session working files, 2026-12-20.
- Tree tests S1 and S2: each test's key, 36 prompts with their answers, and
  scored results, session working files, 2026-12-20.
- Usage counts: the product-planner's usage research of 2026-12-20, with the
  GitHub search API, microsoft/vscode-loc and Microsoft Learn's Korean domain
  analysis page (updated 2026-09).
- Decisions 31719ca2, 3c3c2560 and 420f0dea.
