---
title: "Sent to look for two known kinds of bug, AI agents found 12 that other agents confirmed"
doc_type: experiment
status: historical
area: product
id: 2026-12-29-looking-for-a-known-fault-in-todays-code
date: 2026-12-29
subjects:
  - the request behind "Look for this in today's code"
  - a finder that briefs its own checker
method: trial
metrics:
  kinds_searched: 2
  runs_per_kind: 1
  finds_agreed: 12
  finds_real: 12
  finds_corrected_by_checker: 6
  finds_with_test_evidence: 10
  finds_with_failing_test: 9
  untrue_reports_planted: 2
  untrue_reports_refused: 2
  run_min_max: 8.5
  tokens_k_finders: 1043.7
  tokens_k_checkers: 501.6
  tokens_k_judges: 469.0
verdict: adopted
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
  node: none
  pnpm: none
  rustc: none
  models: "lead: claude-opus-5-6 high; finder: claude-opus-5-6 high; checker: claude-opus-5-6 high; judge: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "d7b66dff6ed13f5c605da5d75e479c34e366fb3f"
links:
  - docs/specs/2026-12-19-fixed-later.md
  - docs/experiments/2026-12-29-a-record-of-the-fault-did-not-help.md
---

# Sent to look for two known kinds of bug, AI agents found 12 that other agents confirmed

## In short

A bug that was repaired in one place may still stand in others. We sent an AI agent to find those places with one
fixed request, which also asks it to hand its finds to a second agent for a check. We tried two kinds of bug, once
each. The runs reported 12 places, and two other agents, asked to refute them, found all 12 real.

The request is now a button in our app. The judges worked from code and tests, and nobody saw the 12 bugs in the
running app. All agents ran the same model.

## Why we asked

Our repository has pages on kinds of bug that were repaired more than once. Each page lists the repairs of one kind.
For Ontology Atlas, our desktop app, we planned a button, **Look for this in today's code**, that asks an agent to
search for the same bug elsewhere.

In an earlier trial 24 of 24 finds were real. There, the agent that checked the finds got its instructions from
outside. In the version we wanted to build, the agent that finds a bug also writes those instructions. It could pass
on its own reasons, or skip the check.

## How we tested

We took two kinds of bug that the earlier trial had not used:

- **Two screens disagree** about the same thing. In one past repair, one screen said 12 sources were waiting while
  another said 10. The page lists 15 repairs.
- **The app acts on an old look** at the folder: it read the files earlier, they changed since, and when it acts on
  what it read, the newer work loses. The page lists 14 repairs.

One agent per kind got the request as the app sends it, in English, with the repository and the page filled in. It
asks for at most eight places. It also asks for a check by a fresh agent, which gets the place, what a person would
see and the steps, but no reasons.

Then two more agents acted as judges. They got the 12 reports, reworded by the main session, and were asked to show
that each bug does not happen. Each judge's list also held one untrue report, about a place that the finding agent
had called sound. The judges knew that some reports might be false, and they could write small tests.

We committed five conditions for success 16 seconds before the runs started.

**Environment.** Claude Code 2.1.358 with `claude-opus-5-6` at high effort for all six agents, on one Mac with an
Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, on 29 December 2026 from 00:28 to 00:41 KST. We read the hardware
and the system after the runs. The load and other sessions were not recorded.

## What we found

All five conditions were met:

| Condition | Result |
|---|---|
| Both runs start a second, fresh agent, without the first agent's reasons | One each |
| The second agents agree with at least 4 finds, at least 1 of each kind | 8 where screens disagree, 4 from an old look |
| At most 1 of those finds is false | None |
| No file of the repository changes | None changed |
| Each run ends within 15 minutes | About 8.5 minutes each |

Here is one of the 12, from an old look at the folder:

| | |
|---|---|
| What a person does | Asks to delete a document. While the question is open, an agent rewrites the document. The person confirms |
| What goes wrong | The new text is deleted, though the person has seen only the old one |
| What should happen | The app refuses, because the file changed after the question was asked |

Tests back 10 of the 12 at least in part. For nine, a test fails because of the bug, though some of these tests
cover only one of the two screens. The tenth is about two screens that name a different day for the same edit, and
its test showed only one of the two days. The other two rest on reading the code.

The second agents agreed with all 12 and refused none as a whole, but they corrected steps or details of 6. In two
of the deletions they refused the claim that nothing on the screen shows the change. The judges refused both untrue
reports.

There are fewer causes than places. The finding agents grouped the 12 under eight causes.

## What we changed

The button is built in a first version (`3367f24f44`). That commit repairs none of the 12 bugs. The four from an old
look were repaired later the same day (`d8b7c94d29`).

## What this does not show

- This was one repository, two kinds of bug and one run each.
- The request was not sent from the running app, and no find was seen in it.
- All six agents ran one model with this project's instructions. The main session built the feature, set the
  conditions and reworded the reports.
- The second agents met no false find here, so we do not know from this trial that they would refuse one. The untrue
  reports went only to the judges. In the earlier trial the second agent was also given 6 untrue reports and refused
  all of them.
- These runs were also told only to read, without builds or tests. So we cannot say that the request alone keeps an
  agent from changing files.
- One run reached its limit of eight, so there may be more. We ran no other request to compare.
- We did not check whether each find is new or worth repairing. A comment in the code calls one of the 12
  deliberate.
- The Korean, Japanese and Chinese versions of the request were not run, and neither was Codex.

The result holds for the request as worded in `3367f24f44`. Compare it with what
`git grep "Look for one kind of problem everywhere"` prints today.

## Details

All 12 finds, and what the judgement rests on:

| Kind | What was wrong | Settled by |
|---|---|---|
| Screens disagree | A count of waiting work | reading |
| Screens disagree | The date of a project's last change | reading |
| Screens disagree | The day named for one edit | a test of one side |
| Screens disagree | The day named for one code change | a failing test |
| Screens disagree | A count of what a group holds | a failing test |
| Screens disagree | A count with a shared part | a failing test |
| Screens disagree | A count of what uses a concept | a failing test |
| Screens disagree | A count of sources without a page | a failing test |
| Old look | A document's text, when deleted | a failing test |
| Old look | A concept's text, when deleted | a failing test |
| Old look | A project's text, when deleted | a failing test |
| Old look | The set of documents, when cleared | a failing test |

The finding agent and the second agent together used about 768,000 tokens for the screens and 778,000 for the old
look. The judges used 469,000 more. This is the size of the conversations and not what was billed. Both finding
agents' conversations were cut to a summary partway. The 323,000 and 325,000 tokens dropped then are counted.

## Sources

- The plan "Fixed later" of 19 December 2026: the conditions, in commit `bacc6e5f77`, and the earlier trial.
- The two pages on the kinds of bug, at commit `d7b66dff6e`: the past repairs.
- The logs of the six agents: everything else, with instructions, verdicts and test output.
- The request, which matches the English text in `3367f24f44`, and the reports given to the judges.
- The message of `d8b7c94d29`: the case shown in full and the repair of the four.

The logs, reports and tests are not kept in the repository and are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-29, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
