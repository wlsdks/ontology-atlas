---
title: A first-contact retest kept "bypass code"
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

# A first-contact retest kept "bypass code"

## Question

Does a developer meeting the workarounds chip for the first time understand
its Korean name, "bypass code"? Yes: 6 of 6 fresh readers understood it, as
did 6 of 6 for the loanword spelling of "workaround" and 6 of 6 for the
English "Workarounds". "Makeshift code" failed, 0 of 6. The test also found
what the earlier one never asked about: 9 of 24 readers could not tell
whether the chip's "+3" was good or bad.

## Why it mattered

[The earlier name test](2026-12-20-workarounds-lens-name-test.md) picked the
name, but looking back it missed four things:

- It tested only replacements for the placeholder, 2 readers per name in its
  first round, and never the moment a person first meets the chip.
- It never tested the word "lens". That word appears in no user-facing
  string, 0 in English and 0 in Korean
  ([term audit](2026-12-20-user-facing-term-audit.md)); it reached the owner
  only through the lead's reports.
- The product-planner was not involved; the owner asked where the planner
  was.
- It never asked what the number's change means.

The owner then asked whether users understand "bypass code" at all.

## Method

The product-planner designed the test and wrote it down before any reader
ran.

- **Readers:** 24 fresh runs of Claude Code (`claude -p --model sonnet`, no
  tools, an empty folder), each shown one name only, 6 per name. No human
  panel was available.
- **Persona given:** a Korean developer who hands work to coding agents,
  opening Atlas, a map of their repository's features, after a week of
  merged work.
- **Stimulus:** a text stand-in for the real chip above the map, in the
  shipped format: the name, "12 places", and "+3 in 8 weeks"; in English,
  "12 workarounds · +3 in 8 weeks". No explanation.
- **Questions,** first impression: what does the number count; should it go
  down, up or neither; what do you expect on pressing it; one word for how
  the name feels.
- **Scoring:** understood means code that defers or covers a problem instead
  of fixing its cause; bugs or TODOs in general, a security bypass or a
  network detour are wrong. Pass: at least 5 of 6 understood, at least 5 of
  6 "down", and no security reading.
- **Decision rule:** if the current name passes, it stays; ties go to it.

Each Korean name appears here by its English gloss, per the repository's
language rule.

Environment: the readers ran without the repository, so `base_commit` is
`none`; effort and model version were not recorded.

## Results

| Name (gloss) | Understood | "Down" | Security reading | Feeling word | Verdict |
|---|---|---|---|---|---|
| bypass code (current) | 6/6 | 6/6 | 0 | uneasy ×6 | pass |
| workaround (loanword spelling) | 6/6 | 6/6 | 0 | uneasy ×5, debt ×1 | pass |
| makeshift code | 0/6 | 6/6 | 0 | uneasy ×4, debt ×2 | fail |
| Workarounds (English) | 6/6 | 6/6 | 0 | uneasy ×5, debt ×1 | pass |

All six "makeshift code" readers took it for code marked with TODO or HACK
comments, which Atlas does not count. "Bypass code" readers named shapes
Atlas does count: hard-coding, swallowed errors, skipped tests, fallbacks.
Two of them said the word can sound neutral or intended, the dissent the
earlier test also recorded.

**The change number.** 9 of 24 readers asked whether "+3" is good or bad, or
what the target is. Every reader said the count should go down, so the
count itself reads; its change does not.

## What we changed

By the rule, "bypass code" stays and so does "Workarounds". The "+3"
finding became a pre-registered test of its own (T5 in the term audit),
which proposes "3 more than 8 weeks ago" with a warning tone. The planner's
term review then covered every user-facing word, not just this one.

## What it does not show

- **The readers were language models, not people;** n = 6 per name.
- **A text stand-in, not a capture** of the chip.
- **The English-prompt readers answered in Korean,** because of the
  machine's global answer-language setting; their answers were still
  scorable.
- **The scorer was the lead,** blind to names only through a shuffled file.
- **Whether people read "bypass code" as blaming legitimate workarounds**
  stays unmeasured.

## Sources

- The retest's pre-registration and results file, and the 24 readers'
  answers.
- The term audit's inventory, for the absence of "lens" in user-facing
  strings.
- The lead's facts on what the earlier test missed and the owner's question.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
