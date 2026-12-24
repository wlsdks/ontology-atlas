---
title: "Tests were green; the built app found nothing"
doc_type: experiment
status: historical
area: product
id: 2026-12-24-green-tests-then-the-built-app
date: 2026-12-24
subjects:
  - missing-parts check
  - wiki writing
  - app walk
method: trial
metrics:
  app_walks: 6
  app_walks_blocked: 3
  walk_findings_check_walk_3: 11
  walk_findings_check_walk_4: 3
  walk_findings_wiki_walk_1: 7
  walk_findings_wiki_walk_2: 2
  review_findings: 11
  contract_tests_passed_before_walk: 2980
  browser_tests_passed_before_walk: 18
  history_tests_failing_on_old_code: 6
  fix_min: 22
verdict: fixed
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; implementer: opus high; code-reviewer: opus unrecorded; app-agent: opus unrecorded"
  ci_runner: none
  base_commit: "4ff96029f373bd54c4181fde1bd51e00565afa22"
links:
  - docs/experiments/2026-12-22-a-rule-to-use-what-you-built.md
  - docs/experiments/2026-12-24-four-fifths-of-the-time-was-waiting-for-a-press.md
---

# Tests were green; the built app found nothing

## Question

Two features had passing tests and a finished code review. Do they work in the
built desktop app, with a real agent? At first, no. In 3 of 6 walks through
the app, a fault stopped the main job. The worst one answered "nothing to look
at" while changed code was there.

## Why it mattered

The app keeps a map of a project as Markdown documents. One feature compares a
document with the code that changed after it. The other lets an agent write
wiki pages from source files. In both, a wrong "nothing here" is worse than an
error: nobody looks again.

## Method

The lead, itself an AI agent, drove a built app without a window through a
script that clicks, types and takes pictures. The app's chat ran
`claude-opus-5-6`. The folder was a made-up online shop. Before the first walk
we committed one code change that contradicts a document.

We walked the check four times and the wiki twice, each time on a new build.
Before walk 1 the check had passed 2,980 contract tests and 18 browser tests,
and all 11 findings of a separate code review were fixed.

**Environment:** one 18-core Mac, shared with other builds. Load was not
sampled for the walks; other commands read 1-minute loads between 31 and 78
during walks 2 to 4. The base commit is that of walk 1.

## Results

Times are KST on 2026-12-24.

| Walk | Build | What the app did |
|---|---|---|
| Check 1, 02:22 | `4ff96029f3` | Refused a small concept as "cannot be checked or too large" |
| Check 2, 05:38 | `98801d6dda` | Said there was nothing to look at |
| Check 3, 06:08 | `a78789f716` | Found the changed file; 11 smaller problems |
| Check 4, 10:16 | `65ffe2242a` | Found it; 3 small problems |
| Wiki 1, 06:19 | `d412d24a00` | Wrote the pages, refused to save a right report; 6 smaller problems |
| Wiki 2, 10:28 | `860d02aca4` | Everything asked of it worked; 2 small problems |

**Why walk 2 found nothing.** The app may read only folders the person has
allowed. Each permission, called a grant, has a kind: one for the documents
folder, another for a code folder. The check asked for the code's Git®
history under the documents grant. The app refused, the code dropped the
refusal, and the screen said "nothing". The tests held no grants, so they
could not see it.

The builder had also run the real command after walk 1 and reported that it
found the file. That run did not have the app's grants either.

**Why the wiki refused a right report.** macOS tools often store a Korean or
accented file name decomposed (called NFD): each letter apart. People and
agents write it composed (NFC). Both look the same, but the bytes differ. The
app composed one side of the comparison and not the other, so a source in the
folder was "missing". The agent noticed, and asked to run its own small
program to respell the names in its pages.

**What it cost.** From report to fix commit, walk 2's fault took about 22
minutes. The wait from starting a build to using it was 2 to 10 minutes.

## What we changed

- `416991f56a`: a concept is checked through the parts it contains.
- `a78789f716`: the code's history is read under the code folder's grant, and
  dates that cannot be read are said with a reason. The tests now hold the
  app's grants; with the old code put back, all 6 history tests fail.
- `01d0da0ef5`: names are compared composed on both sides.
- No rule changed in these commits. `AGENTS.md` already asked builders to use
  what they built. It named neither the built app nor its permissions.

None of these commits had landed on `main` when this was written.

## What it does not show

- **How often this happens.** Two features, one folder, one walk per build.
  They were not picked at random.
- **What a person would find.** An agent walked, and it had briefed the
  builders, so it knew where to look.
- **That walks beat other checks.** A test with the right grants also catches
  walk 2's fault, and now does. We did not count what the tests caught first.
- **Speed.** We took pictures after fixed waits. In walk 4 the result was there
  after 4 seconds; in walk 2 the check still ran after 6. One look each.
- **A falling count as progress.** 11 problems, then 3, came from different
  builds and a shorter second walk.

To see whether the tests still guard this, read the code's history under the
documents grant again: the 6 history tests should fail.

## Sources

- The working session's transcript: walk commands, times, and the messages
  that listed the problems.
- The builder's reports in that transcript: test counts, the 6 failing tests.
- The app's pictures of each walk.
- Bodies of the commits named above.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
Git® is a trademark of its owner.
