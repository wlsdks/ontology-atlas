---
title: A term audit of 9,007 strings found 10 drift families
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

# A term audit of 9,007 strings found 10 drift families

## Question

Does every word Atlas shows mean one thing, in words its first users already
use? Not yet. Of 9,007 strings per locale, 1,380 keys hold term-like labels;
the audit found 10 families of inconsistency, including "Needs review" in 5
Korean forms. Five pre-registered tests with 156 model readers then decided
5 terms by rule, left 3 ties for the planner, and failed both wordings of
the workarounds chip's change. Two terms outside the tests stood out:
Harness, unknown to 72 of 72 rail readers, and Review overlapping Git® for
about 57 of 72. The verdict waits for the planner's decisions and a check
with people.

## Why it mattered

The workarounds retest showed a name can pass while the number beside it
confuses, and that an internal word, "lens", had reached the owner without
ever appearing on screen
([retest](2026-12-20-workarounds-name-first-contact-retest.md)).

## Method

1. **Personas,** by the marketer: a developer who hands work to coding agents
   (first), an engineer learning an unfamiliar codebase, and a planner who
   reads the map without code. Team size and tool familiarity are
   assumptions; no visitor has been observed.
2. **Inventory,** by script over the English and Korean catalogs at commit
   7d9d62510a, with an exposure count per term (strings containing it).
3. **Verdict and tests,** by the product-planner: keep, redefine, unify,
   remove, or test. Each test gave 6 fresh readers (`claude -p --model
   sonnet`, no tools) one candidate on a text stand-in of the real surface;
   12 per wording for the chip. Rules were written before any reader ran;
   ties keep the current word. An independent agent scored the answers.

Korean terms appear by their English gloss.

## Results

**Exposure of internal model words** (English / Korean strings; Korean
counts are substring matches): Concept 404 / 442, Ontology 202 / 171,
Project 144 / 128, Relation 118 / 133, Domain 84 / 80, Capability 66 / 66,
Element 39 / 40. Ten code names, "lens" among them, appear in no string.

**Inconsistencies,** among the 10 families: route and label disagree on 8
destinations; 45 English labels have several Korean translations; relation
names and agent permission modes are each defined twice; English is left
inside Korean labels. The planner ranked 10 redefinitions by harm (exposure
times confusion), first the first-run action; schema words stay, only display
names may change.

**Term tests** (understood out of 6; chip: unsure whether good or bad, out
of 12):

| Test | Candidates and scores | Decided by rule |
|---|---|---|
| T1 Capability kind | Capability 6, Feature 6; Korean competency word 5, feature word 6 | English keeps Capability; Korean tie, rule silent |
| T2 Element kind | Element 6, Component 6, Code 6; Korean element 5, component 6, code 6 | English keeps Element; Korean tie without the current word, undecided |
| T3 For you | For you 2 (6 of 6 read a recommendation feed), Waiting on you 6, Your turn 6; Korean: all three 6 | English must change, tie undecided; Korean keeps "your turn" |
| T4 Workshop | Workshop 0, Running agents 6, Worktrees 0; Korean the same pattern | switch to "Running agents" in both |
| T5 Change chip | current "+3 in 8 weeks": 12 unsure; proposed "3 more than 8 weeks ago" in a warning colour: 10 unsure | both fail; no rule for that case |

The Korean competency word passed T1 yet read as a person's skill to 8 of
the 24 Korean readers who saw it across T1 and T2. One reader decides T2's
Korean result. In T5, 8 of the 10 unsure readers knew the direction was bad
but not whether 12 is a good level; 2 doubted the direction.

**Outside the tests,** across the 72 readers of the navigation rail: 72 did
not know what Harness is, and about 57 saw Review and Git as overlapping, a
keyword estimate.

## What we changed

Nothing in the product yet. By rule, "Running agents" replaces Workshop and
For you must change; the planner decides the three ties, the chip after its
double fail, and what to do about Harness and the Review–Git overlap.

## What it does not show

- **Model readers, 6 per candidate:** one reader can flip a result.
- **Stimulus effects.** The rail marked the tested label with brackets:
  Workshop readers took them for "selected" or beta, and most wrong readings
  of the Korean workroom word read them as a name placeholder. About 10 of
  36 Korean rail readers could not find the marked label. The chip was a
  text stand-in; its colour was described in words, and all 12 cited it.
- **No screen was opened** for the inventory; exposure counts strings, not
  views.
- **The personas are assumptions** until people read the terms.

## Sources

- The personas, the term inventory and its script output, the planner's
  verdict, the tests' pre-registration, the 156 answers and the independent
  scoring.
- Decision 25afd00f and
  [the rail-tab name test](2026-12-19-rail-tab-names-five-second-test.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.
