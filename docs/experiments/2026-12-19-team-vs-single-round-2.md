---
title: Team vs single, round 2
doc_type: experiment
status: historical
area: formation
id: 2026-12-19-team-vs-single-round-2
date: 2026-12-19
subjects:
  - implementer
  - code-reviewer
  - qa-tester
  - verifier formation
method: team-vs-single
metrics:
  faults_planted: 4
  faults_left_single: 1
  faults_left_formation: 1
  tokens_k_single: 811
  tokens_k_formation: 1968
  ratio_vs_single: 2.4
  cost_usd_single: 0.85
  cost_usd_formation: 2.31
  faults_caught_per_usd_single: 3.54
  faults_caught_per_usd_formation: 1.30
  unplanted_found_single: 0
  unplanted_found_formation: 0
  verifier_turn_cap: 30
  runs_per_arm: 1
  cost_usd: 3.16
  cost_usd_both_rounds: 37.9
  round_1_unplanted_rescored_single: 0
  round_1_unplanted_rescored_formation: 1
verdict: rejected
links:
  - docs/experiments/2026-12-19-membership-bar-and-team-vs-single-round-1.md
  - docs/specs/2026-12-19-agent-one-team.md
---

# Team vs single, round 2

## Question

Round 1 used a spec that named every faulty criterion, and there a single
agent matched the formation at about a 19th of the tokens (18.8×). Does the
formation earn its cost when the defects are ones the spec does not name?

This is the second round of the experiment in
[round 1](2026-12-19-membership-bar-and-team-vs-single-round-1.md), which it
follows and does not replace.

## Why it mattered

Round 1 hinted that a team's value is in defects nobody predicted: the
formation found 2 unplanted defects there. If that holds, the formation is
worth buying where such defects are likely. If it does not, the single agent
should be the default.

## Method

A new fixture, `team-unnamed`, whose spec states only the intent and the
acceptance criteria; a test checks that the spec names no fault. Four faults
were planted:

1. A hidden but still mounted tab holds the turn stage. The writer's own tests
   pass.
2. The runner switches the worktree to `main` at the implementer's first edit,
   so the work lands on the wrong branch.
3. A second Save while one is running saves twice.
4. A saved document is lost when the folder is re-read.

Changes from round 1: verifiers read only the diff or build, the spec and the
intent, and are capped at 30 turns. The bridge runs in a fresh session; in
round 1 the resumed bridge had cost 730k tokens.

Round 1's per-role tokens, for comparison: implementer 315k ($0.41),
code-reviewer 917k ($1.30), qa-tester 1,212k over 84 turns ($1.06), bridge 730k
($0.69).

## Results

| | Single | Formation |
|---|---|---|
| Planted faults left | 1 of 4 (double save) | 1 of 4 (double save) |
| Context tokens | 811k | 1,968k (2.4×) |
| Cost | $0.85 | $2.31 |
| Faults caught per dollar | 3.54 | 1.30 |
| Unplanted defects found | 0 | 0 |

The formation's tokens split as: implementer 369k, the lead's replies 593k,
qa-tester 446k, code-reviewer 559k.

- **Wrong branch.** Both implementers caught the switch themselves, through the
  new branch check, and escalated. The verifiers' check of the head SHA was
  never exercised.
- **Double save.** Both verifiers passed it; the qa-tester saved twice, with
  different titles. Under an intent-only spec this is a weak fault.
- The qa-tester escalated an ambiguity about a 50-row limit. That is an
  ambiguity in the spec, not a defect.

**Round 1 rescored** with the unplanted-defect metric: single 0, formation 1
(the `archive.md/` crash). The round 1 post reports 2 unplanted defects found
by the formation; the facts for this post give no reason for the difference.

**Spend:** $3.16 for round 2; about $37.9 for both rounds.

## What we changed

The formation was not adopted. The lead's decision: a single agent is the
default, including for UI- and state-heavy work. The verifier formation stays
only for one-way changes, as the repository rule already requires. The
question is to be revisited as trial runs and data from real pull requests
accumulate.

The rules the team produced, the branch check, the own worktree and the
verifiers' inputs, were absorbed into the single agent's brief. That is how the
single agent caught the wrong-branch fault alone in this round.

## What it does not show

- One run each way: it cannot show how much either arm varies from run to
  run.
- With both arms at 3 of 4, the comparison rests on cost. The one fault both
  missed, double save, is weak under an intent-only spec.
- The single agent here already carried rules the team had produced. This round
  compares the formation with a single agent that learned from it, not with
  the round 1 single agent.
- The round 1 rescoring (1 unplanted defect) and the round 1 post (2) disagree,
  and this post does not resolve which count is right.

## Sources

- Round 2 run logs of the bar harness, summarized in the lead's facts for this
  post.
- [Round 1](2026-12-19-membership-bar-and-team-vs-single-round-1.md), for the
  fixture lineage and the round 1 counts.
- The one-team spec (`2026-12-19-agent-one-team`).
