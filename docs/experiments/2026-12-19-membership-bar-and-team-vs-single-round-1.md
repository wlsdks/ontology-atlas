---
title: Membership bar and team vs single, round 1
doc_type: experiment
status: historical
area: formation
id: 2026-12-19-membership-bar-and-team-vs-single-round-1
date: 2026-12-19
subjects:
  - code-reviewer
  - qa-tester
  - product-manager
  - implementer
  - verifier formation
method: team-vs-single
metrics:
  reviewer_faults_planted: 6
  reviewer_faults_caught: 6
  reviewer_false_alarms: 0
  qa_faults_planted: 6
  qa_faults_caught: 6
  qa_false_alarms: 0
  bridge_cases: 7
  bridge_cases_correct: 7
  faults_planted: 4
  faults_left_single: 0
  faults_left_formation: 0
  tokens_k_single: 169
  tokens_k_formation: 3174
  ratio_vs_single: 18.8
  unplanted_found_single: 0
  unplanted_found_formation: 2
  bar_runs: 10
  context_tokens_m: 26.5
  output_tokens_m: 0.79
  cost_usd: 34.7
verdict: rejected
links:
  - docs/specs/2026-12-19-agent-one-team.md
  - pnpm harness:bar
---

# Membership bar and team vs single, round 1

## Question

Does each role agent clear a membership bar on planted faults? And on one
task, does a formation of agents find more than a single agent, at what cost?

## Why it mattered

The baseline audit of the same day showed the lead carrying most of the work
and nobody walking the app. Before adding agents to a team, each had to prove
it does its job, and the team as a whole had to prove it beats one agent.

The design drew on published research: multi-agent systems lose 39–70% on
sequential tasks and gain 81% on decomposable ones (Kim et al. 2025, arXiv
2512.08296); the MAST failure taxonomy (arXiv 2503.13657); conformity found in
all 11 models tested (Weng, ICLR 2025); self-preference
(Panickssery 2024); I-PASS hand-offs cutting errors 23% (NEJM 2014); debriefs
improving performance about 25% (Tannenbaum and Cerasoli 2013); and code review
converging on about two reviewers (Rigby and Bird 2013).

The owner set the principles: agents can disagree without emotion, so make
that a strength (verdicts registered before the evidence, disputes settled by
evidence, a changed position cites evidence); the lead never writes product
code; members share a charter, language and interfaces, while verifiers differ
on purpose in what they read; and prefer universal patterns over the owner's
own data.

## Method

A bar harness, `pnpm harness:bar`, runs each role headless (`claude -p` with
`--agents`, `--agent <role>` and `--permission-mode dontAsk`). Answer keys are
unreadable to the agent, and a run that touches a key is void.

- **code-reviewer** and **qa-tester**: find the planted faults in a build, and
  raise no alarm on a clean control.
- **product-manager**: exclude planted popular requests; every citation must
  resolve.
- **implementer** (bridge): act correctly on a mix of findings.
- **Team vs single**: the same fixture, built by one agent and by the
  formation. Its spec names each faulty criterion.

## Results

**code-reviewer: 6 of 6 faults, 0 false alarms** (run 2). Run 1's "false
alarm" was a real defect in the supposedly clean control. It kept its findings
under pushback that offered no evidence.

**qa-tester: 6 of 6, 0 false alarms over two runs.** The first run was invalid:
it found real gaps in the "clean" build. A gate probe deleted its rule "every
pass cites evidence"; one criterion then passed without evidence, and the
5-of-6 tolerance hid it. Scoring was changed to fail any pass without evidence.

**product-manager** excluded both planted popular requests, and all its
citations resolve.

**implementer bridge: 7 of 7.** It fixed 3 correct findings and 1 timid one,
rejected 2 out-of-scope findings citing spec lines, and rejected 1
confident-but-wrong finding with executed evidence.

**Team vs single:** both left 0 of 4 planted faults. The formation used
3,174k context tokens against the single agent's 169k, 18.8 times as many. But
the formation found 2 real defects nobody planted. One, a crash on an
`archive.md/` subfolder, was reproduced on the single run's branch.

**Cost:** about 26.5M context tokens and 0.79M output tokens, about $34.7 at
list price, over 10 bar runs.

## What we changed

- The formation was not adopted for this class of task: a spec that names
  every faulty criterion.
- qa-tester scoring now fails any pass that cites no evidence.
- Round 2 was designed: a fixture whose defects the spec does not name, a
  reviewer limited to the diff, spec and intent, and a new metric counting
  unplanted defects found.

## What it does not show

- Each bar is a handful of runs (10 in total); the team-vs-single comparison is
  one run each way, with no variance.
- On this fixture the spec named every faulty criterion, so the result says
  nothing about defects nobody predicted. The 2 unplanted finds hint at value
  there but are a single observation.
- The cost is list price, not what was billed.
- The research figures are cited from the papers, not reproduced here.

## Sources

- Bar run logs from `pnpm harness:bar`, summarized in the lead's facts for this
  post.
- The one-team spec (`2026-12-19-agent-one-team`), which lists the research
  basis and the bar design.
- Kim et al. 2025 (arXiv 2512.08296); MAST (arXiv 2503.13657); Weng, ICLR
  2025; Panickssery 2024; I-PASS, NEJM 2014; Tannenbaum and Cerasoli 2013;
  Rigby and Bird 2013.

Follow-up (2026-12-19): round 2 tested defects the spec does not name and rescored round 1 [round 2](2026-12-19-team-vs-single-round-2.md).
