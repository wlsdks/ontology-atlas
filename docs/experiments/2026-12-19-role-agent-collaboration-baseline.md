---
title: How the role agents collaborated before one team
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

# How the role agents collaborated before one team

## Question

Before the role agents were organized as one team, how did they actually work
together? Who carried the load, how did work pass between agents, and where
did people still have to step in?

## Why it mattered

Changing how agents collaborate needs a baseline to compare against. Without
one, any new formation can only be judged by how it feels.

## Method

An audit of 8 days of agent session transcripts, counting context tokens,
tool calls, agent spawns, messages and permission decisions per role.

## Results

**The lead carried most of the load.** The lead session used 42.2% of 4.08
billion context tokens. Its median run was 225 turns; the longest was 1,733.

**The lead walked the app itself.** About 630 of its calls were app
verification: 247 computer-use calls, 97 browser calls, 192 app launches, 41
screen captures, 35 `ui:look` or `ui:proof` runs and 22 install verifications.
No agent owned that work.

**Work passed through the lead, not between agents.** There were 223 agent
spawns; only 4 of their prompts pointed at an earlier agent's output. The lead
relayed work in 167 messages, 96 of them review or fix feedback. There were
zero messages from one agent to another.

**Rework ran at about two fix rounds per review:** 96 feedback messages after
45 code-reviewer spawns. The most common hand-offs were implementer to
implementer (49), implementer to code-reviewer (12) and code-reviewer to
implementer (11). Five runs exceeded their turn limit.

**The lead also chose the next work:** 88 `gh` issue or pull-request listings
and 45 `decisions:find` runs. It asked the owner 18 questions, mostly about
planning.

**Permissions were almost never a person's decision.** Configuration accepted
25,390 permission decisions; a person decided 16. There were 31 automatic
rejections: 9 from scratchpad `mkdir`/`rm` hooks, 8 from the classifier, 4 for
compound read-only commands, 3 for dangerous removals, and the rest from other
causes.

## What we changed

- The owner allowed `git status`, `ls` and `pgrep` without a prompt (PR #4691),
  and allowed scratchpad `mkdir` locally.
- A reviewer noted that `git status` runs a repository's `core.fsmonitor`
  setting, so it should be avoided in untrusted extracted repositories.
- The baseline named two gaps for the next experiment: no agent verified the
  app by walking it, and no agent picked the next work. Both fell to the lead,
  the most expensive member.

## What it does not show

- One 8-day window of transcripts. The counts describe that week's work mix,
  which may not be typical.
- "About 630" app-walking calls is an approximate total; the listed call
  types sum to 634.
- Token counts show where context was spent, not whether it was wasted.
- It does not show that a team would do better; that is what the next
  experiments tested.

## Sources

- Agent session transcripts over 8 days ending 2026-12-19, summarized in the
  lead's facts for this post.
- [PR #4691](https://github.com/wlsdks/ontology-atlas/pull/4691): the read-only
  command allowances.

Follow-up (2026-12-20): its 167 relays counted every lead message, not only relayed findings [lead tokens per landed PR](2026-12-20-lead-tokens-per-landed-pr.md).
