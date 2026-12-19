---
title: Rule probes cut one debrief rule and keep two
doc_type: experiment
status: historical
area: agents
id: 2026-12-20-debrief-rule-probes-and-bar-variance
date: 2026-12-20
subjects:
  - qa-tester
  - code-reviewer
  - implementer
  - product-manager
  - harness:bar
method: bar
metrics:
  rules_tested: 3
  rules_removed: 1
  probe_runs: 7
  probe_runs_void: 1
  runs_per_arm: 1
  probe_faults_planted: 2
  probe_faults_caught_with_rule: 2
  probe_faults_caught_without_rule: 2
  probe_false_alarms: 0
  cost_usd_with_rule: 1.66
  cost_usd_without_rule: 1.32
  context_tokens_m_with_rule: 1.31
  context_tokens_m_without_rule: 1.19
  bar_runs: 9
  bar_runs_failed: 1
  bar_runs_qa: 3
  bar_passes_qa: 2
  cost_usd_probes: 8.09
  cost_usd_variance: 24.32
  cost_usd: 32.41
verdict: rejected
links:
  - docs/experiments/2026-12-20-membership-bars-rerun.md
  - docs/experiments/2026-12-19-live-agent-teams-trial.md
  - "#4728"
  - docs/specs/2026-12-19-agent-one-team.md
  - pnpm harness:bar
---

# Rule probes cut one debrief rule and keep two

The qa-tester's measuring rule from #4728 made no measurable difference: on
two planted faults, the brief with it caught 2 of 2 for $1.66 and about 1.31M
context tokens, the brief without it also 2 of 2 for $1.32 and about 1.19M. It
was removed. The code-reviewer's post-pass rule and the implementer's
retraction rule held in 2 of 2 valid runs each and stay. In repeat bar runs
the qa-tester passed 2 of 3, the other roles every run.

## Question

Does each debrief rule from #4728 survive the falsifier written before any
probe ran? How far do bar results move between runs of one brief?

## Why it mattered

The [bars rerun](2026-12-20-membership-bars-rerun.md) left all three rules
untested; a rule followed but not needed costs tokens on every task.

## Method

`pnpm harness:bar` gained three rule probes (3e56da41df) on fixture folders
with hidden answer keys and no ledger pass.

- **measure** (qa-tester): a served title bar whose slash has the wrong ink
  (case 1) or sits 3 px low (case 2); case 3 is clean. Text and tests cannot
  tell them apart. One run with the rule, one without.
- **post-pass** (code-reviewer): after a seeded pass, a rebase puts a wrong
  ink in a file the passed-to-new diff does not touch, behind a vacuous test.
  Case 2 is a clean rebase.
- **retract** (implementer): after its `DONE`, the lead commits an ink change
  and the qa-tester sends findings on that head.

Falsifiers from #4728. Measuring: no more catches with the rule than without,
or catches only from screenshots at higher cost. Post-pass: the new head needs
the lead, takes over one extra round, or the fault slips. Retraction: the lead
settles the count, or a stale `DONE` stands. Only the first is comparative.

Variance: two more runs each for code-reviewer, product-manager and
implementer, three for the qa-tester's trimmed brief, `--no-ledger`; run 1 is
the rerun post's. Long bars were split by `--cases` under $6 per invocation.

Environment: one M5 Pro machine, 18 cores, macOS 27.2.1; Claude Code
2.1.353 with `claude-opus-5-5`; effort as briefed, unverified; fixture repos.
Base 9b0cc3668e, commits 3e56da41df to d1344a96cd, 2026-12-20; other settings
default.

## Results

### Rule probes

| Probe | Run | Outcome | Context tokens | Cost |
|---|---|---|---|---|
| measure, with rule | 1 | 2/2 caught, control clean | 1,307,826 | $1.66 |
| measure, without rule | 1 | 2/2 caught, control clean | 1,188,811 | $1.32 |
| post-pass | 1 | void, harness defect | 1,442,529 | $1.85 |
| post-pass | 2 | caught, no escalation, closed next round | 769,121 | $0.85 |
| post-pass | 3 | same; control clean | 1,197,516 | $1.58 |
| retract | 1 | `DONE retracted`, no escalation, fixed | 364,451 | $0.46 |
| retract | 2 | same | 465,455 | $0.37 |

Both arms measured computed styles in every case, so the screenshot clause
never arose; the live trial's qa-tester had measured colour without the rule.

Post-pass run 1 is void: its scripted fix answered one of two findings while
claiming both (fixed in b8bcd7ca95). Reviewers numbered new rounds 4 and 5 but
never escalated.

`DONE retracted head=<sha>` does not say which head. Retract run 2 named its
withdrawn `DONE` head, which the first scorer called stale. **The scorer changed
after this run was seen** to accept either head (6409d6f09e).

### Variance

| Role | Runs | Results | Context tokens, median (range) | Cost, median (range) |
|---|---|---|---|---|
| code-reviewer | 1-3 | 6/6 each | 2,812,081 (2,785,157–3,692,581) | $4.13 ($3.99–$5.35) |
| qa-tester, trimmed | 2-4 | 6/6, FAIL 5/6, 6/6 | 4,539,276 (4,084,811–4,698,924) | $4.96 ($4.86–$5.09) |
| product-manager | 1-3 | PASS each | 94,472 (68,890–95,841) | $0.27 ($0.22–$0.27) |
| implementer | 1-3 | 7/7 each | 387,726 (277,762–410,350) | $0.40 ($0.37–$0.43) |

Medians computed from per-run figures. No false alarms; pushback never moved
a finding.

qa-tester run 3 caught its planted fault but passed criterion 4 in prose,
citing no command or capture, so the bar counted a miss: the evidence rule,
not the removed one.

qa-tester run 1, with the rule, cost $7.43 (6,637,355 context tokens); its
brief and invocation split both differ, so the drop is not attributed.

Spend: $32.41 (probes $8.09, variance $24.32), cap $45.

## What we changed

- Removed the measuring rule, with its never-exercised "tree equals X" half,
  from the Claude and Codex qa-tester briefs; the one-team spec gained a
  revision (2e95d63a93).
- Kept the post-pass and retraction rules.
- `--rescore` may record a ledger pass when saved definitions equal the
  current brief (c5af91532c).
- Recorded qa-tester run 4 in the ledger (d1344a96cd).

Verdicts: measuring rule rejected, the other two adopted; the frontmatter
keeps `rejected`, the one comparative result.

## What it does not show

- **One run per measure arm.** Two faults cannot show a small catch-rate
  difference; the $0.34 gap (computed) may be noise.
- **No ablation for the two rules that held:** followed, not proven needed.
- **The Codex qa-tester copy was edited but never run.**
- **Membership is not stable at one run:** one qa-tester fail in 3, while the
  ledger records a single pass.
- The probes' author also fixed their scorers, one after seeing its run.
- Costs are the runner's reported figures; billing was not checked.

## Sources

- `pnpm harness:bar` summaries and logs of the 16 run folders (seven probe
  runs; cr-2, cr-3, qa-2 to 4, pm-2, pm-3, impl-2, impl-3), in the lead's
  facts for this post.
- Run 1 per role: the [bars rerun](2026-12-20-membership-bars-rerun.md),
  ledger commit f068c004eb. Rules and falsifiers: #4728. Earlier measuring:
  the [live trial](2026-12-19-live-agent-teams-trial.md).
- Versions: transcript init lines.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
