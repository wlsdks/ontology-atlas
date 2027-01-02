---
title: 'All 6 AI readers understood "bypass code"; the "+3" beside a name was unclear to 9 of 24'
doc_type: experiment
status: historical
area: naming
id: 2026-12-20-workarounds-name-first-contact-retest
date: 2026-12-20
subjects:
  - Workarounds lens
  - product-planner
method: five-second-test
metrics:
  names_tested: 4
  readers: 24
  readers_per_name: 6
  understood_winner: 6
  understood_loanword: 6
  understood_makeshift: 0
  understood_english: 6
  security_readings: 0
  readers_unsure_of_change: 9
  readers_per_name_earlier_test: 2
verdict: adopted
links:
  - docs/experiments/2026-12-20-workarounds-lens-name-test.md
  - docs/experiments/2026-12-20-user-facing-term-audit.md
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

# All 6 AI readers understood "bypass code"; the "+3" beside a name was unclear to 9 of 24

## In short

A small label on our map counts places in the code and says how the count has changed, for example by +3 in 8 weeks.
Its Korean name means "bypass code". We wanted to know whether a developer understands that name at first sight. All
6 AI readers who saw that name did, so it stays. Two other names did equally well, and "makeshift code" failed with
0 of 6.

The readers also showed what our earlier test had never asked about. Of all 24, 9 could not tell whether "+3" is
good or bad, or what number to aim for. That got a test of its own. We asked one model six times a name, and no
person.

## Why we asked

The label stands above the map of a codebase that our desktop app, Ontology Atlas, draws. It counts workarounds,
which is code that defers or covers a problem instead of fixing its cause. An
[earlier test](2026-12-20-workarounds-lens-name-test.md) had given the count its Korean name, "bypass code". The
maintainer then asked whether users understand that name at all.

The earlier test could not answer this. It had only compared an older name with its possible replacements, with 2
readers a name in its first part, and never showed the moment in which a person first meets the label. It had not
asked what a change of the number means, and the agent that plans our features had taken no part in that test.

## How we tested

The planning agent designed the test and wrote it down before any reader ran. No group of people was available, so
the readers were 24 fresh runs of Claude Code, 6 for each of four names. A reader had no tools, started in an empty
folder and saw one name only.

Each was told to be a Korean developer who hands work to coding agents and opens the app after a week of merged
work. It then read the label as plain text, in the form the app uses, without an explanation:

| Language | What the reader saw |
|---|---|
| Korean, with one of three names | the name, "12 places", "+3 in 8 weeks" |
| English | "12 workarounds · +3 in 8 weeks" |

It gave its first impression: what the number counts, whether it should go down, up or neither, what it expects when
it presses the label, and one word for how the name feels.

An answer counted as understood if it named code that defers or covers a problem instead of fixing its cause. Bugs
or TODOs in general were wrong, and so was a way around a security check or a detour in a network. To pass, a name
needed at least 5 of 6 readers who understood it, at least 5 of 6 who said "down", and none who thought of security.
If the current name passed, it would stay, even in a tie.

Our documents are in English, so the Korean names stand here by their meaning.

**Environment.** The readers ran as `claude -p --model sonnet`, without the repository, on a Mac with an Apple M5
Pro (18 cores, 48 GB) and macOS 27.2.1. The model's exact version and its effort setting were not recorded.

## What we found

Three of the four names passed, the current one among them, and no reader thought of security. Each row holds the
six readers of one name:

| Name | Understood | Should go down | In one word | Result |
|---|---|---|---|---|
| bypass code (current) | 6/6 | 6/6 | uneasy, 6 times | passed |
| "workaround" in Korean letters | 6/6 | 6/6 | uneasy 5 times, debt once | passed |
| makeshift code | 0/6 | 6/6 | uneasy 4 times, debt 2 times | failed |
| Workarounds (English) | 6/6 | 6/6 | uneasy 5 times, debt once | passed |

The readers of "bypass code" named things the app does count: values written straight into the code, errors that are
swallowed, tests that are skipped, fallbacks. All six readers of "makeshift code" expected code marked with a TODO
or HACK comment, which the app does not count.

Two readers of "bypass code" said that the word can sound neutral or intended. The earlier test had recorded that
doubt as well.

### The change beside the number was unclear

All 24 readers said that the count should go down, so they understood the number itself. Yet 9 of them asked whether
"+3" is good or bad, or what the target is.

## What we changed

By the rule set beforehand, "bypass code" stays, and so does the English name.

For the "+3" we planned a separate test of "3 more than 8 weeks ago" in a warning colour. Its result stands in the
[count of our terms](2026-12-20-user-facing-term-audit.md): there the old wording and the new one both failed. The
planning agent also went on to review every word that a user sees.

## What this does not show

- The readers were language models, not people, and only 6 saw each name.
- They read a line of text, not a picture of the label on the map.
- The readers of the English label answered in Korean, because a setting of the machine asks for Korean answers.
  Their answers could still be scored.
- The main session, the agent that hands out the work, scored the answers. The names were hidden from it only by a
  file in shuffled order.
- Whether people read "bypass code" as blame for a legitimate workaround is still not measured.

## Details

The earlier test had two more gaps. It did not cover "lens", our own word for such a view of the map. No text in the
app uses that word: the [count of our terms](2026-12-20-user-facing-term-audit.md) found it 0 times in English and 0
in Korean. The maintainer knew it only from the reports of the main session. And it was the maintainer who asked
where the planning agent had been.

## Sources

- The plan of the test, its results and the answers of the 24 readers. They are not public.
- The count of our terms, for the absence of "lens" in the app's texts and for the result of the later test.
- The main session's notes: what the earlier test had missed, and what the maintainer asked.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
