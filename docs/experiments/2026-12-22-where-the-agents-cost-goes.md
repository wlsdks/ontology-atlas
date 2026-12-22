---
title: Implementers cost most, half of it re-reading
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-where-the-agents-cost-goes
date: 2026-12-22
subjects:
  - lead
  - implementer
  - code-reviewer
  - product-planner
  - bug-fixer
  - repo-inspector
  - web-researcher
method: audit
metrics:
  window_days: 14
  cost_usd_leads: 906
  cost_usd_leads_repriced: 1017
  cost_usd_subagents: 2378
  cost_usd_implementer: 1381
  lead_sessions: 35
  lead_landing_share_pct: 20
  implementer_runs: 164
  implementer_runs_messaged: 57
  implementer_after_message_share_pct: 29
  implementer_review_message_share_pct: 14
  implementer_single_call_turn_pct: 94
  implementer_cache_read_share_pct: 52
  implementer_explore_share_pct: 13
  implementer_read_chain_saving_max_pct: 13
  implementer_half_turns_saving_max_pct: 26
  implementer_cache_loss_share_pct: 7.8
  prs_merged: 601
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
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded"
  ci_runner: none
  base_commit: "61b4eb1e039771090bf31f9d902443120db6c027"
links:
  - docs/experiments/2026-12-20-lead-tokens-per-landed-pr.md
  - 3e86555649
---

# Implementers cost most, half of it re-reading

## Question

Which part of two weeks of agent work cost most, and what in it is waste? The
`implementer` role cost most: about $1,381 of $2,378 spent on subagents, 52% of
it re-reading cached context. Leads cost $906, or about $1,017 with a pricing
error fixed, and a fifth of that went on landing, waiting and watching CI.
No single large waste showed.

## Why it mattered

We wanted to cut cost where it is, not where we guessed it was.

## Method

Read-only scripts counted this repository's local Claude Code transcripts over
the 14 days to 2026-12-22, 21:57 KST. Bars and trials were left out.

- **Price:** list prices per million input tokens: $4 for Claude Opus 5.5 and
  5.6, $2 for Claude Sonnet 5.5. Output costs 5 times input, a cache write
  1.25 times, a cache read 0.05 times.
- **Turn:** one model reply. Patterns in its tool calls sort it.
- **Edit:** an edit tool call, or a shell command that writes a file.
- **Lost cache:** a turn that wrote again over 30% of what the turn before it
  had cached.

**Corrected price.** The scripts price every cache write at the five-minute
rate, 1.25 times input. All lead writes were the one-hour kind; subagent writes
were all five-minute. Five bar runs' own reported costs match only at twice
input for one-hour writes. We reran the lead scripts at that rate, 12,347 turns
by then: the "repriced" columns.

**Environment:** one Apple M5 Pro Mac, macOS 27.2.1, Claude Code 2.1.355, a
repository of 13,368 tracked files. Load was not read.

## Results

### Subagents: $2,378

| Role | Opus 5.5 | Opus 5.6 | Sonnet 5.5 |
|---|---|---|---|
| `implementer` | 160 runs, $1,364 | 2, $9 | 2, $4 |
| `code-reviewer` | 66, $224 | | |
| `investigator` | 20, $163 | | |
| `general-purpose` | 20, $96 | 14, $17 | 36, $15 |
| `spec-writer` | 20, $101 | | |
| `product-planner` | 19, $69 | | |
| `bug-fixer` | 9, $67 | | |
| `claude` | 3, $60 | | |
| `web-researcher` | 14, $28 | 10, $27 | |
| `repo-inspector` | 15, $30 | 4, $7 | |
| `design-reviewer` | 12, $33 | | |
| `tech-writer` | 8, $6 | 3, $8 | |
| `researcher` | 14, $10 | | |
| `work-splitter` | 3, $9 | | |
| `slice-planner` | 3, $5 | | |
| `content-designer` | 5, $4 | | |
| `auditor` | 3, $4 | | |

The script printed its 24 largest rows, which add up to $2,360; the other
~$18 is not broken down.

### Six roles, turn by turn

A cell with a colon gives turns, then their cost and share of the role's total.

| Count | `implementer` | `code-reviewer` | `product-planner` | `bug-fixer` | `repo-inspector` | `web-researcher` |
|---|---|---|---|---|---|---|
| Runs | 164 | 68 | 19 | 9 | 19 | 24 |
| Turns | 22,338 | 3,489 | 853 | 1,056 | 817 | 829 |
| Total | $1,381 | $226 | $69 | $67 | $38 | $54 |
| Before the first edit | $183 (13%) | $144 (64%) | $21 (30%) | $14 (20%) | $23 (61%) | $41 (75%) |
| First to last edit | $1,080 (78%) | $53 (23%) | $26 (37%) | $47 (71%) | $10 (25%) | $5 (10%) |
| After the last edit | $118 (9%) | $30 (13%) | $22 (33%) | $6 (9%) | $5 (13%) | $8 (15%) |
| Cache reads | $723 (52%) | $75 (33%) | $18 (27%) | $33 (50%) | $13 (34%) | $15 (28%) |
| Cache writes | $332 (24%) | $81 (36%) | $30 (44%) | $17 (26%) | $12 (32%) | $19 (34%) |
| Output | $326 (24%) | $70 (31%) | $20 (29%) | $16 (24%) | $13 (34%) | $21 (38%) |
| Uncached input | $0 (0%) | $0 (0%) | $0 (0%) | $0 (0%) | $0 (0%) | $0 (0%) |
| Turns that read or search | 10,362: $580 (42%) | 2,427: $139 (61%) | 497: $39 (57%) | 531: $33 (49%) | 389: $14 (38%) | 194: $13 (24%) |
| Turns that edit | 5,136: $385 (28%) | 133: $13 (6%) | 98: $11 (15%) | 132: $10 (15%) | 40: $3 (8%) | 18: $1 (3%) |
| Turns that run checks | 3,216: $177 (13%) | 262: $15 (7%) | 53: $3 (5%) | 167: $9 (14%) | 70: $5 (12%) | 42: $6 (10%) |
| Turns with other shell work | 3,308: $207 (15%) | 627: $54 (24%) | 164: $11 (16%) | 212: $14 (21%) | 310: $15 (41%) | 562: $33 (60%) |
| Turns with text only | 316: $31 (2%) | 40: $5 (2%) | 41: $5 (7%) | 14: $1 (2%) | 8: $1 (2%) | 13: $2 (3%) |
| Turns with 0 tool calls | 316 | 40 | 41 | 14 | 8 | 13 |
| Turns with 1 tool call | 21,072 | 3,189 | 714 | 997 | 721 | 410 |
| Turns with 2 tool calls | 821 | 192 | 71 | 38 | 55 | 140 |
| Turns with 3 tool calls | 98 | 43 | 11 | 6 | 21 | 93 |
| Turns with 4 tool calls | 25 | 19 | 11 | 1 | 7 | 44 |
| Turns with 5 or more tool calls | 6 | 6 | 5 | 0 | 5 | 129 |
| Read-only turns before another | 6,738: $375 (27%) | 1,982: $110 (49%) | 347: $27 (39%) | 382: $24 (35%) | 280: $9 (25%) | 91: $5 (10%) |
| Cache re-reads in those turns | $179 (13%) | $40 (18%) | $6 (9%) | $10 (15%) | $5 (12%) | $2 (3%) |
| Turns before the first edit, median | 20 | 36 | 21 | 35 | 19 | 22 |
| Context at start, median tokens | 20,541 | 19,429 | 26,042 | 24,777 | 21,660 | 22,126 |
| Largest context, median tokens | 223,788 | 151,762 | 134,096 | 209,113 | 122,354 | 150,033 |
| Cache-read share of input tokens | 98.2% | 95.9% | 93.9% | 98.0% | 96.4% | 95.3% |
| Turns that lost the cache | 110: $107 (7.8%) | 28: $25 (11.2%) | 20: $16 (22.7%) | 6: $6 (9.5%) | 0: $0 (0.0%) | 0: $0 (0.0%) |
| Most that half the turns would save | 26% | 17% | 13% | 25% | 17% | 14% |

**94% of implementer turns make one tool call** (21,072 of 22,338), and each
turn re-reads the whole context. Batching saves less than that suggests, since
cache writes and output stay: at most 13% if every read-only turn followed by
another cost no re-read, at most 26% if all turns were halved.

**110 implementer turns lost the cache,** about $107 (7.8%). We did not
establish why.

### Messages to a running implementer

57 of 164 runs got a further message from the lead or a peer.

| Implementer cost | |
|---|---|
| First pass | $845 |
| After a message | $399 (29%) |
| After other text | $137 |

| What the message was about | Messages | Cost after it | Share |
|---|---|---|---|
| Review found defects | 52 | $197 | 14% |
| Conflict or moved main | 12 | $51 | 4% |
| Design or copy result | 14 | $49 | 4% |
| Other | 11 | $39 | 3% |
| Decision or next piece | 12 | $33 | 2% |
| Cut off: network, restart, cap | 5 | $17 | 1% |
| Red check | 9 | $15 | 1% |

The runs also held 118 notices from their own background jobs, 61 reminders,
33 automatic summaries, 33 other texts and 2 interruptions.

### Leads: $906 in 35 sessions, 12,336 turns

| What the cost went on | Turns | Cost | Repriced |
|---|---|---|---|
| **All** | 12,336 | $906 | $1,017 |
| Cache reads | | $552 (61%) | $552 (54%) |
| Cache writes | | $183 (20%) | $293 (29%) |
| Output | | $171 (19%) | $172 (17%) |
| Read and look | 4,259 | $275 (30%) | $309 (30%) |
| Land, wait, watch CI | 2,351 | $185 (20%) | $211 (21%) |
| Talk to the owner | 1,944 | $135 (15%) | $148 (15%) |
| Edit files itself | 1,491 | $131 (14%) | $145 (14%) |
| Brief or message agents | 784 | $71 (8%) | $78 (8%) |
| Run checks itself | 1,040 | $70 (8%) | $78 (8%) |
| Other tools | 467 | $39 (4%) | $48 (5%) |
| Context under 100K tokens | 587 | $27 (3%) | $35 (3%) |
| Context 100K to 200K | 4,337 | $272 (30%) | $323 (32%) |
| Context 200K to 300K | 4,627 | $349 (38%) | $380 (37%) |
| Context over 300K | 2,785 | $258 (28%) | $280 (28%) |

Terminal sessions were 21 of the 35 ($888), desktop ones 2 ($15), and scripted
ones 12 ($3). The ten largest held 90% of the cost. Re-reading context above
200K tokens cost $118, above 100K $312. Writing a whole context again cost $30
($49 repriced).

| Landing and waiting | Turns | Cost | Repriced |
|---|---|---|---|
| Look at CI runs or their logs | 569 | $50 | $61 |
| Read the landing log | 597 | $44 | $50 |
| Sleep | 411 | $29 | $31 |
| Ask a pull request's state | 168 | $16 | $20 |
| Integration branch | 224 | $15 | $16 |
| Create or edit a pull request | 178 | $14 | $14 |
| Other GitHub calls | 94 | $9 | $10 |
| Other | 78 | $6 | $6 |
| Start a landing | 29 | $2 | $2 |
| *Straight after another such turn* | *851* | *$59* | *$65* |

| Reading and looking | Turns | Cost | Repriced |
|---|---|---|---|
| Search or print source | 2,435 | $160 | $179 |
| Read a job's or agent's output | 912 | $63 | $69 |
| Repository state | 844 | $60 | $67 |
| Read a file | 390 | $26 | $30 |
| Other | 413 | $25 | $28 |
| Read a diff | 268 | $17 | $18 |

### Counts we got wrong first

- **Exploration at 41%.** The first script put $565 of implementer cost before
  the first edit, because it missed edits made through the shell. Counting
  them gives $183 (13%), and the median first edit moves from turn 46 to 20.
- **"Continued" runs.** The first count, 109 on a rerun, included automatic
  summaries and notices. A second skipped entries flagged as automatic
  and found 27 runs and $241 (17%). Sorting by who sent the text gives 57.
- **Cost per pull request.** We divided $3,284 by 177, about $18.55. But 177
  counts only main-branch commits titled as a merge of a pull request. GitHub
  lists 601 merged, about $5.46 each. We trust neither (see the limits).

## What we changed

`.claude/rules/git.md` now tells a lead to run a landing in the background and
not to watch it (commit `3e86555649`). `adopted` means the rule is in; its
effect is not measured.

## What it does not show

- **A cost per pull request.** The transcripts hold no cost on 8 to 10 or 18
  December (UTC) and only ~$16 on 15 to 17, yet pull requests merged then.
  Work in other tools or profiles is not counted.
- **How much is waste.** The savings are ceilings, and they overlap. Some
  messages brought new work, not rework.
- **Exact classes.** Words in the text sorted messages and commands, so those
  splits are approximate.
- **A bill.** These are list prices. The turn-by-turn table prices two Sonnet
  5.5 runs as Opus, so it says $1,381 where the role table adds up to $1,377.
- **Exact totals.** The transcripts grew while we counted, this session's
  among them, so two outputs can differ by a few dollars or turns.
- One repository, one machine, one window; we wrote the scripts and the agents.

## Sources

- Output of the counting scripts: cost by role and model, turns and cache by
  role, implementer messages and their reasons, lead cost, lead waiting.
- Reruns the same evening: the lead scripts at the one-hour price, the first
  versions of the implementer scripts, and counts of cache-write kind and cost
  by day.
- Pull requests: GitHub's merged list and the main branch's history,
  2026-12-08 to 2026-12-22, 22:00 KST.
- An earlier count: [lead tokens per landed pull request](2026-12-20-lead-tokens-per-landed-pr.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
