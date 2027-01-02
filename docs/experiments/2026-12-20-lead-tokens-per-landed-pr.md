---
title: With a team, one change cost the main session 12.0M tokens; without, 7.6M and 8.5M each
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

# With a team, one change cost the main session 12.0M tokens; without, 7.6M and 8.5M each

## In short

We had hoped that a team of AI agents would take work off the main session, the one that talks with the person and
hands out tasks. On one day we compared the one change a team had made with 16 changes made in our usual way. With
the team, the main session used 12.0M tokens for its change. In the two sessions that worked as usual, it was 7.6M
and 8.5M for each.

With the team, the main session passed on no findings between agents, but it did not write less. So we gave up
expecting the team to save work there. This is one day and one tiny team task, whose fixed costs probably weigh
heavily.

## Why we asked

The post on a [trial](2026-12-19-live-agent-teams-trial.md) said that a team of AI agents had settled a change by
writing to each other, and that the main session had passed on 0 findings. It set this against 167 messages in [8
days of usual work](2026-12-19-role-agent-collaboration-baseline.md).

It read as if the team had taken a large load off the main session. But the two numbers count different things. The
167 are all messages that main sessions sent to agents, and the 0 are only those that carry one agent's finding to
another. We had to count both ways on the same day.

## How we tested

A script read the records of all agent sessions of 19 December 2026 (UTC). It counted tokens that were read, written
and kept in or taken from the cache. A change, here a merged pull request, belongs to the session that opened or
merged it. When a main session worked on several changes, we split its tokens by the time at which each pull request
was opened. The figures for a single change are therefore approximate. We compare whole sessions, which this split
does not touch.

One reader judged 44 messages of the main sessions by hand: does the message pass on an agent's finding, or
something else? The main sessions had sent 4 more. Our notes do not name them, but the number fits the 4 messages
that the trial's main session sent after its change was merged. They are described below.

We compare three main sessions. One led the trial with the team. The other two, here called A and B, worked as
usual. Session A also coordinated the trial from outside, but the trial ran in a session of its own. So A's figures
do not hold the trial's tokens.

**Environment.** The machine and the model versions were not recorded.

## What we found

26 pull requests were merged that day. We could assign 17 of them: 1 to the trial, 7 to A and 9 to B. For the other
9, no record names a session. So "usual" stands for the 16 changes of A and B.

### The team did not lower the tokens of the main session

| For each merged change | Team trial | Usual, A | Usual, B |
|---|---|---|---|
| Tokens of the main session | 12.0M | 7.6M | 8.5M |
| Share of all tokens for the changes | 42% | 20% | 29% |
| Turns of the main session | 95 | about 38 | about 39 |

With its final report and with closing the team, the main session of the trial came to 13.3M. We had expected the
team to lower its load, and the data of this day do not support that.

### It passed on no findings, and wrote about other things

| Messages of the main session | Team trial, 1 change | Usual, 16 changes |
|---|---|---|
| All messages | 13 | 35, or 2.2 a change |
| Messages that pass on a finding | 0 | 13, or 0.8 a change |

Of the 13 messages in the trial, 9 came before the change was merged. The last 4 were a report and three that ended
the agents. In place of findings, the main session sent decisions, rules and requests to look back on the work. One
message was hard to judge. It told the writing agent how a question of the reviewer had been settled, and we did not
count it as a finding.

### A fault in our own counting

Our command `pnpm harness:tokens` took each session it found at the top level for a main session. The three agents
of the trial's team ran as such sessions. The command therefore showed too large a share for the main session when a
team was at work.

## What we changed

We gave up the assumption that the team lowers the load of the main session. Nothing else changed about when we use
a team. The command was repaired in another pull request (#4727), and both earlier posts link here.

## What this does not show

- This is one day of one person's work, and one trial: a fix of one line. A planted bug, a reproduction of the real
  one and a look back at the end are fixed costs, and they probably make up much of its figures. We cannot say how
  much these would vary.
- Session A also coordinated the trial, and did the count of the 8 days and the posts about them. Our notes do not
  say that this work was taken out, so A's 7.6M for each change probably hold it.
- The split by time gives too little to a pull request that stays open long, and too much to its neighbour.
- We do not know where the 9 pull requests without a session belong, and did not guess.
- One reader judged the messages. Where a new agent was started with words from an earlier one, we did not count
  that as passing on a finding.

## Details

Most of these tokens are context that is read again from the cache: 98.0–98.8% for the main sessions. The totals
therefore show how long the context was, more than how much new work was done. The share of 42.2% in the count of
the 8 days left out what the models wrote. Here that is 1–2%, so the two can be compared to within about a point.

10 more pull requests only carried others into `main` and were left out. So were 5.0M tokens of agents in A's work
and 127.0M in B's that belong to no merged pull request.

The post on the trial counts 6 messages of the main session. Our script finds 9 before the merge, and 3 of these
belong to the closing of the trial (looking back, reporting or ending an agent). Without those 3 it would be 6 as
well, but we did not check that they are the same 6.

## Sources

- The tables of our script (`measure.py`), run on 20 December 2026 over the records of the day before, with the
  judgements made by hand. They are not public.
- [#4710](https://github.com/wlsdks/ontology-atlas/pull/4710): the team's change.
- #4727: the repair of the command.
- The [trial](2026-12-19-live-agent-teams-trial.md), for the 0 findings and the 6 messages.
- The [count of 8 days](2026-12-19-role-agent-collaboration-baseline.md), for the 167 messages, 96 of which were
  about a review or a fix.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
