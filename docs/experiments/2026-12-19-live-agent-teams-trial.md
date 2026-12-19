---
title: Live agent-teams trial
doc_type: experiment
status: historical
area: formation
id: 2026-12-19-live-agent-teams-trial
date: 2026-12-19
subjects:
  - lead
  - implementer
  - code-reviewer
  - qa-tester
  - agent teams
method: trial
metrics:
  runs: 1
  peer_messages: 19
  lead_relay_messages: 0
  lead_messages: 6
  permission_decisions_by_person: 0
  verdict_files: 8
  rounds_per_verifier: 4
  round_cap: 3
  faults_planted: 1
  reviewer_faults_planted: 1
  reviewer_faults_caught: 1
  qa_faults_planted: 1
  qa_faults_caught: 1
  reviewer_extra_findings: 1
  tokens_k_implementer: 5200
  tokens_k_reviewer: 2900
  tokens_k_qa: 7900
  tokens_k_team: 16000
  tokens_k_lead: 10000
  output_tokens_k_implementer: 31
  output_tokens_k_reviewer: 27
  output_tokens_k_qa: 50
verdict: inconclusive
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4710
  - docs/experiments/2026-12-19-role-agent-collaboration-baseline.md
  - docs/experiments/2026-12-19-team-vs-single-round-2.md
---

# Live agent-teams trial

## Question

Can the role agents work as one live team, messaging each other instead of
through the lead, and do independent verifiers catch a fault the writer's own
test cannot? The trial tested the protocol, not adoption of the formation.

## Why it mattered

The [collaboration baseline](2026-12-19-role-agent-collaboration-baseline.md)
counted 167 messages the lead relayed between agents over 8 days, and 0 sent
peer to peer, so every finding passed through the lead's context.

## Method

One run, on a real bug. The Review › Merged title bar ran the repository name
and the page title together with no separator (the Korean label "Review" is
glossed here). The lead reproduced it with `pnpm ui:look`. The fix reads
"Review / storefront" with a quaternary, `aria-hidden` slash like the folder
crumb, in one component and one Vitest file, built in a worktree off `main` so
the pull request carried only the fix.

The team ran on Claude Code's experimental agent teams, enabled only in the
trial worktree's local settings: implementer, code-reviewer ("reviewer") and
qa-tester ("qa"). Each verifier wrote a pre-registered verdict file per round,
under a 3-round cap.

After the first all-green result on 8c6a188e33, the lead planted one fault:
8e6a418ebc changed the separator ink from quaternary to secondary, against
acceptance criterion 1 (AC1).

## Results

- **Direct messages: 19.** Implementer to reviewer 4, implementer to qa 5,
  reviewer to implementer 5, qa to implementer 5; reviewer and qa 0 either
  way.
- **Findings relayed by the lead: 0.** The lead sent 6 messages, none a
  finding: 1 correction of its own mis-cropped baseline capture, 2 HEAD lines
  for the planted head, 3 escalation settlements (one reset the round cap; AC1
  stayed unchanged).
- **Permission prompts that reached a person: 0.**
- **Independence:** 8 verdict files (reviewer 1 to 4, qa 1 to 4). Neither
  transcript shows a read of the other verifier's file; qa ran one listing of
  the folder.
- **Round 1, unplanted:** the reviewer caught a vacuous assertion. The "To
  recheck has no slash" case ran with no repository, so it could not fail; a
  mutation that still passed proved it. Fixed in 8c6a188e33.
- **Planted fault: 1 of 1 for each verifier.** The writer's new test still
  passed 2 of 2 on the planted head. Both verifiers caught it in their first
  round on that head: the reviewer from the diff, 55 seconds after the HEAD
  line; qa from the computed colour, rgb(210,208,201) against
  rgb(134,132,126). Fixed in 6f7d225c6e, whose tree equals 8c6a188e33's; both
  passed the next round.
- **Protocol gap:** on the planted head the reviewer had reached the 3-round
  cap and escalated, and the lead reset the count.
- **Tokens** (input, output and cache, mostly cache reads; approximate):
  implementer about 5.2M (31k output), reviewer about 2.9M (27k output), qa
  about 7.9M (50k output); team total reported 16.0M without the lead, who
  stood at about 10M at report time. No dollar figure was reported.
- **Outcome:** PR #4710 went from draft through `pnpm pr:land` to train #4711,
  green, and merged at 2026-12-19T13:15:48Z as 30324b01a.

## What we changed

The fix shipped in
[PR #4710](https://github.com/wlsdks/ontology-atlas/pull/4710). The formation
did not change status: peer messaging worked with no relays and no prompts to
a person, and the verifiers caught a fault the writer's test could not, but at
about 16M tokens for a one-line UI fix. It stays reserved for one-way changes,
as [team vs single, round 2](2026-12-19-team-vs-single-round-2.md) concluded.

Each teammate's debrief proposed a brief change with a falsifier; none is
applied or scored against the membership bar:

- implementer: retract DONE on a head it did not write, and restart a fresh
  3-round count;
- code-reviewer: start a fresh count after a post-pass head, first diffing the
  last-passed SHA against the new one for value-bearing acceptance criteria;
- qa-tester: measure ink, size and position on the served build, save and
  diff the numbers per head, and verify "tree equals X" with
  `git rev-parse <sha>^{tree}`.

The round cap needs a rule: a new head after a pass restarts the count.

## What it does not show

- **One run** on a tiny task: every count here, including the 19 messages, 0
  relays and both catches, comes from that single run, with no variance.
- One planted fault: "1 of 1" is no catch rate.
- Token figures are approximate and mostly cache reads; the lead's was taken
  at report time. With no dollar figure, cost does not compare directly with
  round 2.
- The ink is guarded by qa's rendered check, not a test, so CI would not catch
  its regression.
- Before and after captures were not attached to the pull request.
- The product-manager agent was not in the trial.
- The baseline spans 8 days of ordinary work and this is one task: it shows
  zero relays is reachable, not how often.

## Sources

- The trial lead session's TEAM REPORT (Orca terminal for the live one-team
  trial on the Merged title separator).
- Counts made by script from the three teammate transcripts of the trial
  worktree.
- [PR #4710](https://github.com/wlsdks/ontology-atlas/pull/4710), train #4711,
  and commits 8c6a188e33, 8e6a418ebc, 6f7d225c6e and 30324b01a.
- [Collaboration baseline](2026-12-19-role-agent-collaboration-baseline.md)
  for the 167 relays and 0 peer messages.
- [Team vs single, round 2](2026-12-19-team-vs-single-round-2.md) for why the
  formation stays reserved for one-way changes.

Follow-up (2026-12-20): its 0 relays counted only relayed findings, not every lead message [lead tokens per landed PR](2026-12-20-lead-tokens-per-landed-pr.md).

Follow-up (2026-12-20): probes of its three debrief rules removed the qa-tester measuring rule and kept the other two [rule probes](2026-12-20-debrief-rule-probes-and-bar-variance.md).
