---
title: Our app's 9,007 texts mixed up terms in 10 ways; one label had 5 Korean translations
doc_type: experiment
status: historical
area: product
id: 2026-12-20-user-facing-term-audit
date: 2026-12-20
subjects:
  - user-facing copy
  - marketer
  - product-planner
method: audit
metrics:
  personas: 3
  strings_per_locale: 9007
  message_files_per_locale: 93
  term_like_keys: 1380
  distinct_en_labels: 1142
  inconsistency_families: 10
  ko_forms_of_needs_review: 5
  en_labels_with_several_ko: 45
  coined_names_never_shown: 10
  redefinitions_ranked: 10
  term_tests_registered: 5
  term_test_readers: 156
  term_rule_decisions: 5
  term_rule_ties_undecided: 3
  rail_readers: 72
  rail_readers_harness_unknown: 72
  rail_readers_review_git_overlap_est: 57
  chip_readers_unsure_current: 12
  chip_readers_unsure_proposed: 10
  chip_readers_per_wording: 12
verdict: inconclusive
links:
  - docs/experiments/2026-12-20-workarounds-name-first-contact-retest.md
  - docs/experiments/2026-12-19-rail-tab-names-five-second-test.md
  - decision 25afd00f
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
  models: "lead: opus unrecorded; marketer: opus high; product-planner: opus high; readers: sonnet default"
  ci_runner: none
  base_commit: "7d9d62510aba0158226f952430c969611b9378aa"
---

# Our app's 9,007 texts mixed up terms in 10 ways; one label had 5 Korean translations

## In short

Every word in our app should mean one thing that new users know. On 20 December 2026 it was not so. In its
9,007 texts, each in English and Korean, we found 10 groups of inconsistent terms. "Needs review" alone had 5 Korean
forms.

We then tested words on 156 AI readers, by rules set beforehand. That settled 5 words, left 3 ties, and
failed both versions of one label. None of the 72 readers of our menu knew what its item "Harness" was, the screen for rules and checks that guide AI agents. Nothing in the app had changed when this was written. The
readers were a language model, 6 for most words, so one can turn a result.

## Why we asked

Ontology Atlas is a desktop app in which people and AI agents keep one map of a codebase. It has words of its own
for the things on that map and for its screens.

Another [name test](2026-12-20-workarounds-name-first-contact-retest.md) had just shown two problems. Readers
understood the name of a label and were still confused by the number beside it. And "lens", a word of our own, had
reached the maintainer through the reports of the main session, the agent that hands out the work, although it never
stood on a screen.

## How we tested

**Whom the words are for.** An agent that writes the app's texts described three users. The first is a developer who
hands work to coding agents. The others are an engineer who learns an unfamiliar codebase, and a planner who reads
the map without reading code. These are assumptions, since we had not observed any visitor.

**Counting.** A script read all English and Korean texts at commit 7d9d62510a and counted in how many of them each
term stands.

**Testing.** An agent that plans the product decided for each term whether to keep it, explain it better, unify it,
remove it or test it. Five tests followed. Each reader was a new session of the model Sonnet without tools. It saw
one word in a text that stood in for the real screen, and there were 6 readers for each word. One test, of a label
with a number, had 12 for each version. The rules were written before any reader ran, and in a tie the old word stays. How many of the 6 had to understand a word was not recorded in the first version of this post. An agent that
had no part in the work scored the answers.

We give Korean words by their meaning in English.

**Environment.** A Mac with an Apple M5 Pro and macOS 27.2.1, readers started with `claude -p --model sonnet`. The
exact model version was not recorded.

## What we found

### Ten groups of inconsistent terms

Of the 9,007 texts in each language, 1,380 hold something like a term. At that commit, we found 10 groups of
trouble. Five examples:

- "Needs review" has 5 different Korean forms.
- At 8 places, the address of a page and its label use different words.
- 45 English labels have more than one Korean translation.
- The names of the relations on the map are defined twice, and so are the names of the modes that say what an agent
  may do.
- Some Korean labels still held English words.

The planning agent ranked 10 terms that need a better explanation by how often they appear and how much they
confuse. The label of the very first action came first. Ten of our internal code names, "lens" among them, stood in
no text at all.

### What the readers understood

The table gives, for each word, how many of its 6 readers understood it. The last column says what the rule decided:

| What was tested | Readers who understood it, of 6 | Decision |
|---|---|---|
| "Capability", a kind of thing on the map, in English | Capability 6, Feature 6 | Capability stays |
| The same in Korean | "competency" 5, "feature" 6 | Counted as a tie; the rule did not settle it |
| "Element", another kind, in English | Element 6, Component 6, Code 6 | Element stays |
| The same in Korean | "element" 5, "component" 6, "code" 6 | Tie between the two new words |
| "For you", the page of decisions that wait for the person, in English | For you 2, Waiting on you 6, Your turn 6 | Has to change, tie between the two others |
| The same in Korean | All three 6 | "Your turn" stays |
| "Workshop", the page of running agents, in both languages | Workshop 0, Running agents 6, Worktrees 0 | Changes to "Running agents" |

"For you" shows how a word can mislead. The page holds what only the person can decide. All 6 readers described a
feed of recommendations, even the 2 whose answer was scored as right.

A word can also pass and still be a poor one. 5 of 6 readers understood the Korean "competency" in its own test, but
over two tests 8 of the 24 readers who saw it took it for a skill of a person.

### A label that failed in both versions

The fifth test was on a label that counts workarounds in the code and says how the number changed. We asked whether
the reader can tell if the change is good or bad:

| Version | Readers who were unsure, of 12 |
|---|---|
| "+3 in 8 weeks", the one in use then | 12 |
| "3 more than 8 weeks ago", in a warning colour | 10 |

Both failed, and we had no rule for that case. With the new version, 8 of the 10 unsure readers knew that the
direction was bad, but could not say whether 12, the total in the test, is many. The other 2 doubted the direction
itself.

### What the readers said about the rest of the menu

72 readers saw our whole menu. None of them knew what Harness is. About 57 of the 72 saw Review and Git® as
overlapping. That figure is an estimate, from a count of keywords in their answers.

## What we changed

Nothing in the app when this was written. By the rules, "Running agents" was to replace "Workshop", and "For you"
needed another name. The planning agent had still to decide the three ties, the label that failed twice, and what to
do about Harness and about Review and Git. We also wanted to check the words with people, so the result is
undecided.

## What this does not show

- All readers were a language model, and most words had 6. One reader decides the Korean result for "Element".
- Our texts for the test steered some answers. Brackets marked the tested word in the menu. Readers of "Workshop"
  took them to mean "selected" or "beta", and most who misread the Korean word for it took it for a placeholder.
  About 10 of 36 Korean readers of the menu did not find the marked word at all.
- The label was shown as text, with its colour described in words. All 12 readers of that version mentioned the
  colour.
- We opened no screen to count the terms. The counts are of texts, which says nothing about how often people see
  them.
- The three users are assumptions until people have read the words.

## Details

At commit 7d9d62510a, the texts stand in 93 files for each language. The 1,380 that hold a term have 1,142 different
English labels.

In how many texts our words for the map stand. The Korean counts also find a word inside a longer one:

| Word | English texts | Korean texts |
|---|---|---|
| Concept | 404 | 442 |
| Ontology | 202 | 171 |
| Project | 144 | 128 |
| Relation | 118 | 133 |
| Domain | 84 | 80 |
| Capability | 66 | 66 |
| Element | 39 | 40 |

The words that stand in the files themselves were to stay as they are. Only the names shown on screen were open to
change.

The five words settled by the rules are Capability and Element in English, "Your turn" in Korean, and "Running
agents" in both languages.

## Sources

- The three users, the counts with the script's output, the planning agent's decisions, the rules of the tests, the
  156 answers and their scores. They are not public.
- Decision 25afd00f and the [test of the menu's names](2026-12-19-rail-tab-names-five-second-test.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.

Follow-up (2027-01-02): a second test of the menu's words led to new names for two pages and moved the setup of agents into Harness [newer post](2026-12-20-rail-words-round-2-and-tree-tests.md).

Reworded (2027-01-02): the first version is in the repository's history.
