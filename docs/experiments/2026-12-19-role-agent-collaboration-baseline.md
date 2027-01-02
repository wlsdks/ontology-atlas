---
title: Main sessions used 42.2% of our agents' tokens in 8 days; no helper wrote to another
doc_type: experiment
status: historical
area: agents
id: 2026-12-19-role-agent-collaboration-baseline
date: 2026-12-19
subjects:
  - lead
  - implementer
  - code-reviewer
  - permissions
method: audit
metrics:
  window_days: 8
  context_tokens_m: 4080
  lead_context_share_pct: 42.2
  lead_median_turns: 225
  lead_max_turns: 1733
  lead_app_walk_calls_est: 630
  agent_spawns: 223
  prompts_citing_prior_output: 4
  lead_relay_messages: 167
  review_fix_feedback_messages: 96
  reviewer_spawns: 45
  peer_messages: 0
  runs_over_max_turns: 5
  ask_user_questions: 18
  permission_decisions_by_config: 25390
  permission_decisions_by_person: 16
  permission_auto_rejects: 31
verdict: adopted
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4691
---

# Main sessions used 42.2% of our agents' tokens in 8 days; no helper wrote to another

## In short

Before we changed how our AI agents work together, we counted how they had worked so far. We read the records of 8
days. The main sessions, which talk with the person and hand out the work, used 42.2% of all context tokens. They
also opened and checked the built app themselves, in about 630 calls. No helper agent ever sent a message to
another.

Two jobs had no agent of their own: checking the running app, and choosing what to do next. We took those as the
gaps to close. The counts come from one stretch of 8 days and do not show that a team would do better.

## Why we asked

We were about to organize the AI agents that write our app as one team. Until then, a main session gave one helper
agent the code to write and another the review. Without a count from before, we could have judged the new way only
by how it felt.

## How we tested

We went through the records of all agent sessions of the 8 days up to 19 December 2026. For each kind of agent we
counted the context tokens, the calls of tools, the helper agents started, the messages and the decisions about
permissions. Context tokens are what a model reads, counted again at each step.

**Environment.** The machine and the model versions were not recorded.

## What we found

### The main sessions carried the largest share

All agents together read 4.08 billion context tokens, and the main sessions 42.2% of them. Half of the main sessions
ran for 225 turns or more, and the longest for 1,733.

Part of that was the work of checking the app on screen, which no other agent had as its job. Most of these calls
steered the mouse and the keyboard or started the app. They add up to 634; the figure of about 630 is rounded:

| What the main session did | Calls |
|---|---|
| Steer the app with mouse and keyboard | 247 |
| Start the app | 192 |
| Use a browser | 97 |
| Take a picture of the screen | 41 |
| Run our commands that draw and check a screen | 35 |
| Check an installed app | 22 |

They also looked for the next thing to do: 88 listings of issues or pull requests and 45 searches in our decision
records. They asked the maintainer 18 questions, most of them about planning.

### Helper agents did not talk to each other

The main sessions started 223 helper agents. Only 4 of the instructions pointed to something that an earlier agent
had produced.

They sent 167 messages to helper agents, and 96 of those were about a review or a fix. Between two helper agents
there was no message at all. We did not count here how many of the 167 passed on what another agent had found. A
[later post](2026-12-20-lead-tokens-per-landed-pr.md) does that for one day.

Those 96 messages came after 45 reviews, so a review was followed by about two rounds of fixes. Five runs went over
their limit of turns.

Work still went from one helper agent to the next, but through the main session. The table gives the most common
pairs in our notes, which do not say how a hand-over was told from two separate pieces of work:

| Work of this agent | Then work of this agent | Times |
|---|---|---|
| Agent that writes code | Agent that writes code | 49 |
| Agent that writes code | Reviewer | 12 |
| Reviewer | Agent that writes code | 11 |

### A person almost never decided about a permission

The settings allowed 25,390 calls without asking. A person decided 16 times. Another 31 calls were refused
automatically:

| Reason | Calls |
|---|---|
| Our own check on making and deleting temporary folders | 9 |
| The agent program's own automatic safety check | 8 |
| Several read-only commands joined in one line | 4 |
| A dangerous deletion | 3 |
| Other reasons | the remaining seven |

## What we changed

The maintainer allowed three read-only commands without a question: `git status`, `ls` and `pgrep` (#4691). Making
temporary folders was allowed on this machine only. A reviewer added a warning. `git status` starts a program that a
repository can name in its settings (`core.fsmonitor`), so it should not be run in an unpacked repository that we do
not trust.

For the next experiment we noted two jobs without an agent: checking the running app and choosing the next work.
Both had fallen to the main session, the most expensive member.

## What this does not show

This is one stretch of 8 days with its own mix of work, which may not be typical. The counts show where tokens went,
and not whether they were wasted. They do not show that a team would do better either. The next experiments tested
that.

The figure of about 630 calls is approximate.

## Sources

- The records of our agent sessions over the 8 days that end on 19 December 2026, as the main session summarized
  them for this post. They are not public.
- [#4691](https://github.com/wlsdks/ontology-atlas/pull/4691): the three commands that are now allowed.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-19, except where it names a later day.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-20): its 167 relays counted every lead message, not only relayed findings [lead tokens per landed PR](2026-12-20-lead-tokens-per-landed-pr.md).

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that the main sessions relayed work between agents in 167 messages. That is the count of all messages they sent to other agents, as the later post on lead tokens shows.
