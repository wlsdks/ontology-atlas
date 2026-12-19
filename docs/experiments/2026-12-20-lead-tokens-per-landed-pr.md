---
title: Lead tokens and relays per landed pull request
doc_type: experiment
status: historical
area: formation
id: 2026-12-20-lead-tokens-per-landed-pr
date: 2026-12-20
subjects:
  - lead
  - agent teams
  - harness:tokens
method: audit
metrics:
  window_days: 1
  runs: 1
  prs_landed: 26
  prs_unattributed: 9
  lead_tokens_m_per_pr_trial: 12.0
  lead_tokens_m_per_pr_usual_a: 7.6
  lead_tokens_m_per_pr_usual_b: 8.5
  tokens_k_lead: 12000
  lead_token_share_pct_trial: 42
  lead_token_share_pct_usual_a: 20
  lead_token_share_pct_usual_b: 29
  lead_turns_trial: 95
  lead_messages: 13
  lead_messages_per_pr_usual: 2.2
  lead_relay_messages: 0
  lead_relay_messages_per_pr_usual: 0.8
  relay_labels_judged: 44
  lead_cache_read_pct_min: 98.0
  lead_cache_read_pct_max: 98.8
verdict: rejected
links:
  - docs/experiments/2026-12-19-live-agent-teams-trial.md
  - docs/experiments/2026-12-19-role-agent-collaboration-baseline.md
  - https://github.com/wlsdks/ontology-atlas/pull/4710
---

# Lead tokens and relays per landed pull request

## Question

Does working as one agent team lower the lead's load? Measured as lead tokens
and lead messages per landed pull request, on 2026-12-19 (UTC), for the
[live agent-teams trial](2026-12-19-live-agent-teams-trial.md) against the
day's usual flow.

## Why it mattered

The trial post set its "0 relays" against the
[collaboration baseline](2026-12-19-role-agent-collaboration-baseline.md)'s
"167 relays", which read as the team removing the lead's relay work. The two
counts used different definitions, so the comparison needed redoing on one
day with both definitions.

## Method

A measuring script (`measure.py`) read the day's local session transcripts.
Tokens are input, output, cache creation and cache reads, each response counted
once. A pull request belongs to the session that created or landed it; train
pull requests are excluded. Lead tokens are split per pull request by time
windows between creation times, so per-PR figures are approximate; the
per-session rows are the comparison.

Every lead SendMessage was hand-labelled: agent relay (carries one agent's
finding to another), borderline, owner relay, tool relay, lead's own decision,
or end (debrief, report, shutdown). Two counts follow:

- **Baseline way:** every SendMessage the lead sent. The baseline's 167 was
  this count over 8 days; 96 of them matched a review/fix regex.
- **Strict way:** only messages relaying another agent's finding. The trial's
  0 was this count.

## Results

26 pull requests landed (10 trains excluded); 17 were attributed to three
lead sessions, 9 to none. Two usual-flow leads ("A", 7 pull requests; "B",
9) and the trial lead (1 pull request, #4710).

**Messages, baseline way:** the trial lead sent 13 for 1 pull request (9
before its last landing, 4 after: a report and 3 shutdowns). The usual flow
sent 35 for 16, 2.2 per pull request.

**Messages, strict way:** the trial had 0 relays (+1 borderline, telling the
implementer how the reviewer's escalation was settled). The usual flow had 13
for 16, 0.8 per pull request.

The trial changed **what** the lead sent, verdicts, rules and debriefs instead
of relays, not **how much** it sent.

**Lead tokens per landed pull request:** trial 12.0M (13.3M with the report
and shutdowns); usual flow 7.6M (A) and 8.5M (B). Lead share of the pull
request work: 42% in the trial, 20% and 29% in the usual flow. Lead turns: 95
in the trial, about 38 and 39 per pull request in the usual flow.

The hypothesis that the team's gain is lower lead load is **not supported** on
this day's data.

**Measurement defect:** `pnpm harness:tokens` labels every top-level
transcript a lead, so it counts the three trial teammates as leads and
overstates the lead share for agent teams.

The trial post counts 6 lead messages; this script counts 9 before the last
landing, 3 of them labelled end. This post does not resolve the difference.

## What we changed

- The hypothesis is rejected for this day; the formation's status is
  unchanged.
- A fix so `pnpm harness:tokens` stops counting agent-teams teammates as the
  lead is being made in a separate pull request.
- Follow-up lines on both earlier posts point here.

## What it does not show

- **One day, one owner, one trial.** The trial was a one-line UI fix whose
  fixed costs, a planted fault, a reproduction and debriefs, dominate its
  lead figures; no variance.
- **Mixed lead sessions.** Lead A also coordinated the trial, the baseline
  audit and the experiment posts.
- **Approximate per-PR splits.** Time windows give a long-running pull request
  little lead time and its neighbour too much.
- **Hand labels.** One reader judged all 44 lead messages; spawn prompts
  quoting earlier agents were not counted.
- **9 of 26 landed pull requests unattributed**; no transcript names their
  branches or numbers, and they were not guessed. 5.0M and 127.0M agent tokens
  of A's and B's work not on a landed pull request are excluded.
- **Cache reads are 98.0–98.8% of lead tokens**, so totals track context
  length more than new work. The baseline's 42.2% excluded output; output is
  1–2% here, so the two compare to within about a point.

## Sources

- Output of the measuring script `measure.py` over 2026-12-19 (UTC)
  transcripts, run 2026-12-20 with its per-day overrides and hand labels: the
  per-session, per-PR and label tables and the headline.
- The trial lead's transcript and its three teammates' transcripts, joined by
  team name.
- [PR #4710](https://github.com/wlsdks/ontology-atlas/pull/4710), the trial's
  pull request.
- [Live agent-teams trial](2026-12-19-live-agent-teams-trial.md) for the 0
  relays and 6 lead messages.
- [Collaboration baseline](2026-12-19-role-agent-collaboration-baseline.md)
  for the 167 and 96.
