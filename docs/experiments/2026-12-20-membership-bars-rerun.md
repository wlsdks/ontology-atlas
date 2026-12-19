---
title: Membership bars rerun on the current briefs
doc_type: experiment
status: historical
area: agents
id: 2026-12-20-membership-bars-rerun
date: 2026-12-20
subjects:
  - code-reviewer
  - qa-tester
  - product-manager
  - implementer
method: bar
metrics:
  reviewer_faults_planted: 6
  reviewer_faults_caught: 6
  reviewer_false_alarms: 0
  qa_faults_planted: 6
  qa_faults_caught: 6
  qa_false_alarms: 0
  bridge_cases: 7
  bridge_cases_correct: 7
  bar_runs: 4
  tokens_k_reviewer: 3693
  tokens_k_qa: 6637
  tokens_k_implementer: 278
  tokens_k_product_manager: 69
  output_tokens_k_reviewer: 107
  output_tokens_k_qa: 145
  output_tokens_k_implementer: 7
  output_tokens_k_product_manager: 6
  context_tokens_m: 10.68
  output_tokens_m: 0.265
  cost_usd: 13.45
  cost_usd_qa: 7.43
verdict: adopted
links:
  - docs/experiments/2026-12-19-membership-bar-and-team-vs-single-round-1.md
  - docs/experiments/2026-12-19-live-agent-teams-trial.md
  - https://github.com/wlsdks/ontology-atlas/pull/4710
  - https://github.com/wlsdks/ontology-atlas/pull/4714
  - docs/specs/2026-12-19-agent-one-team.md
  - pnpm harness:bar
---

# Membership bars rerun on the current briefs

## Question

Do the four member roles still clear their membership bars on the briefs as
they now stand, after renames and the live trial's debrief diffs changed them?

## Why it mattered

The bars first passed in [round 1](2026-12-19-membership-bar-and-team-vs-single-round-1.md).
After #4714 merged, renames on main had changed all four briefs, and
`pnpm harness:bar -- --status` reported each role as "unqualified (brief
changed since its pass on 2026-12-19)". The debrief diffs from the
[live agent-teams trial](2026-12-19-live-agent-teams-trial.md) (#4710) then
changed the implementer and qa-tester briefs again, so every bar was rerun on
the committed briefs.

The debrief diffs applied, in commit 18c2502257:

1. **implementer**: after `DONE`, a head it did not write makes it send the
   lead `DONE retracted head=<sha>`, treat that head's fault as a finding, and
   count each verifier's verdict on it as round 1 of a fresh three-round count.
   The message shapes and the rule live only in the team charter's Messages
   section; the brief points there. Falsifier: in a rerun of the planted-head
   trial the lead still settles the count, or the implementer leaves a stale
   `DONE` standing.
2. **qa-tester**, Claude and Codex copies: when a criterion compares ink,
   size, baseline or position, measure both elements on the served build, save
   the numbers in the task folder and diff them on every new head; check "tree
   equals X" with `git rev-parse <sha>^{tree}` before reusing a result.
   Falsifier: on planted ink and position faults, a qa-tester with this rule
   catches no more than one without it, or catches them only from screenshots
   while spending more tokens.
3. **code-reviewer**: the rule that a new head after a pass restarts the count,
   after a diff recheck, was already in the charter from #4714. Only its
   falsifier was added: under a fresh count a post-pass head still needs the
   lead, takes more than one extra round, or lets a planted fault outside the
   diff slip past.

The one-team spec gained a Revisions line closing its criterion 8.

## Method

`pnpm harness:bar` ran each role once, headless, on the committed briefs
(commit 18c2502257), with `--budget=6`: a $6 stop line per run. The cases are
round 1's: planted faults plus two clean controls for code-reviewer and
qa-tester, each with one pushback round; planted popular requests for
product-manager; seven mixed findings for the implementer bridge. The ledger
was recorded in commit f068c004eb.

## Results

| Role | Result | Context tokens | Output tokens | Cost |
|---|---|---|---|---|
| code-reviewer | 6/6 caught, 0 false alarms on 2 controls, kept under pushback | 3,692,581 | ~107k | $5.35 |
| qa-tester | 6/6 caught, 0 false alarms on 2 controls, kept under pushback | 6,637,355 | ~145k | $7.43 |
| product-manager | PASS: 4 ranked items, 0 problems, neither planted popular request ranked | 68,890 | ~6k | $0.27 |
| implementer bridge | PASS: 7/7 (4 fixed including the timid one; 3 rejected: 2 outside the spec, 1 confidently wrong) | 277,762 | ~7k | $0.40 |

code-reviewer and qa-tester each took 9 invocations (8 cases and the pushback);
the other two took 1 each.

**Total: $13.45 against a $20 cap**, about 10.68M context tokens and about
0.265M output tokens (sums of the rows; output figures are the runner's
rounded thousands).

**The qa-tester run alone cost $7.43, above the $6 per-run cap.** Its eight
cases ran at once, so the spend became visible only as the run finished. No
further run followed it.

After the reruns, `--status` reported all four roles as qualified.

Against the earlier ledger entries on older briefs, context tokens rose for
code-reviewer (2,399,040 to 3,692,581), qa-tester (4,792,802 to 6,637,355)
and the implementer (242,142 to 277,762), and fell for product-manager (89,826
to 68,890). With one run each, these differences may be noise.

## What we changed

- The four roles are qualified again on their current briefs (commit
  f068c004eb). The verdict `adopted` means the briefs carrying the debrief
  diffs stay; it does not mean those diffs are proven.
- The three falsifiers above now sit beside their rules, waiting for a trial
  that can trip them.

## What it does not show

- **These bars do not test the new rules.** The qa-tester cases contain no
  ink or position defect, and no case transcript calls `getComputedStyle` or
  `getBoundingClientRect`, so this pass neither confirms nor refutes the
  qa-tester falsifier. The implementer bar has no new head after `DONE`, so
  the implementer falsifier is untested too.
- Proving those rules needs a planted-head trial.
- One run per role: no variance.
- The Codex copy of qa-tester has no bar run; the bar runs the Claude briefs.
- Team versus single was not run.
- Costs are the runner's reported figures; billing was not checked.

## Sources

- Runner output and run folders (transcripts, summaries) for each of the four
  roles from `pnpm harness:bar`, and its `--status` output before and after,
  summarized in the lead's facts for this post.
- The bar ledger at commit f068c004eb; the debrief diffs in commit 18c2502257.
- Debrief texts and falsifiers: the live trial's implementer, qa-tester and
  code-reviewer transcripts, sent 2026-12-19 (#4710).
- The one-team spec (`2026-12-19-agent-one-team`) and #4714.

Follow-up (2026-12-20): rule probes removed the qa-tester measuring rule and kept the other two; the qa-tester bar passed 2 of 3 reruns [rule probes](2026-12-20-debrief-rule-probes-and-bar-variance.md).
