---
title: Two features had passed their tests, and the built app still failed in 3 of 6 tries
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

# Two features had passed their tests, and the built app still failed in 3 of 6 tries

## In short

Two features of our desktop app had passed their tests and a code review. We wanted to know whether they work in the built
app, with a real AI agent. At first they did not: in 3 of 6 tries, a fault stopped the main job. The worst one answered
that there was nothing to look at, although the code had changed.

The faults are repaired. The tests had missed that one because they left out the permissions that the built app needs.
Now they include them. We tried two features in one folder, and the agent that tried them had also given the
instructions for building them.

## Why we asked

The app, Ontology Atlas, keeps a map of a codebase as Markdown documents, which people and AI agents write. Each
document describes one concept, for example something that the code can do. One of the two features compares a
document with the code that changed after it was written. The other lets an agent write wiki pages from source files.

In both, a wrong "nothing here" is worse than an error message, because nobody looks again. The first feature had
passed 2,980 contract tests and 18 tests in a browser. A separate code review had listed 11 findings, and all were
repaired. We wanted to see whether that was enough for the built app.

## How we tested

The main session, itself an AI agent, drove the built app without a window. A script clicked, typed and took pictures. The
folder was a made-up online shop. Before the first try we changed its code so that it contradicted one of the documents.
The right answer was therefore known: the comparison had to find that change.

We tried the comparison four times and the wiki twice, each time in a new version of the app.

**Environment.** One Mac with an Apple M5 Pro (18 cores), macOS 27.3, shared with other builds. The agent in the app's chat
ran on `claude-opus-5-6`. We did not measure the load for these tries. Other commands read loads between 31 and 78 over one
minute during tries 2 to 4 of the comparison.

## What we found

The first try of each feature failed, and so did the second try of the comparison. Times are KST on 2026-12-24:

| Try | Version | What the app did |
|---|---|---|
| Comparison 1, 02:22 | `4ff96029f3` | Failed: refused a small concept as "cannot be checked or too large" |
| Comparison 2, 05:38 | `98801d6dda` | Failed: said that there was nothing to look at |
| Comparison 3, 06:08 | `a78789f716` | Found the changed file. 11 smaller problems |
| Comparison 4, 10:16 | `65ffe2242a` | Found it. 3 small problems |
| Wiki 1, 06:19 | `d412d24a00` | Failed: wrote the pages, but refused to save a correct report. 6 smaller problems |
| Wiki 2, 10:28 | `860d02aca4` | Did everything that was asked. 2 small problems |

### Why the app said that there was nothing

| | Second try of the comparison |
|---|---|
| What was there | A code change that contradicts a document |
| What the app said | There was nothing to look at |
| What it should have said | The file that had changed |

The app may read only folders that the person has allowed. There is one kind of permission for the folder with the
documents and another for a folder with code. The comparison asked for the Git® history of the code with the permission for
the documents. The app refused. Our code dropped that refusal, and the screen said "nothing".

The tests had no permissions in them at all, so they could not see this. After the first try, the agent that wrote the
feature had also run the real command, and reported that it found the file. That run had not used the app's permissions
either.

### Why the wiki refused a correct report

On macOS, tools often store a Korean or an accented file name in pieces, with each letter apart (Unicode calls this form
NFD). People and agents write it in one piece (NFC). The two look the same and consist of different bytes.

The app turned one side of its comparison into the joined form and not the other. So a source that was in the folder
counted as missing. The agent noticed, and asked to run a small program of its own to change the spelling in its pages.

### What it took

From the report to the commit with the repair, the fault of the second try took about 22 minutes. Each time, it took 2 to 10
minutes from the start of a build until the app could be used.

## What we changed

- `416991f56a`: a concept is now compared through the parts that it contains.
- `a78789f716`: the history of the code is read with the permission for the code folder. If dates cannot be read, the app
  says so and why. The tests now hold the same permissions as the app. With the old code put back, all 6 tests of the
  history fail.
- `01d0da0ef5`: both sides of a comparison of names are now in the joined form.

No rule changed in these commits. Our instructions for agents already asked them to use what they built. They named
neither the built app nor its permissions. None of the commits was on `main` when we wrote this.

## What this does not show

- How often this happens. We tried two features in one folder, once in each version, and did not pick them at random.
- What a person would find. An agent did the trying. It had also given the coding agents their instructions, so it knew
  where to look.
- That trying the app beats other checks. A test with the right permissions also catches the fault of the second try, and
  now does. We did not count what the tests had caught before.
- Speed. We took pictures after fixed waits. In the fourth try of the comparison the result was there after 4 seconds. In
  the second, it was still running after 6. That is one look each.
- Progress by the count of small problems. It went from 11 to 3, but the versions differed and the later try was shorter.

To see whether the tests still guard this, read the history of the code with the permission for the documents again. The 6
tests of the history should fail.

## Sources

- The transcript of the main session, for the commands, the times and the messages that listed the problems.
- The reports of the coding agent in that transcript, for the number of tests and the 6 that fail.
- The pictures of the app from each try.
- The messages of the commits named above.

The transcript, the reports and the pictures are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.

Reworded (2027-01-02): the first version is in the repository's history.
