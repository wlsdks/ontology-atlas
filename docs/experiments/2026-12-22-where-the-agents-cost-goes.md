---
title: Re-reading the conversation made up 52% of what our coding agents cost in two weeks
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

# Re-reading the conversation made up 52% of what our coding agents cost in two weeks

## In short

We wanted to know which part of two weeks of work by AI agents cost most, and what in it was waste. The agents that
write code cost most: about $1,381 in 164 runs, and 52% of it paid for reading their own conversation again. The main
sessions that hand out the work cost about $1,017, a fifth of it for merging, waiting and watching checks. No single
large waste showed.

A main session now merges in the background and does not watch. We have not measured the effect. The figures are list
prices, and the count has gaps: it holds no cost for four of the days and only ~$16 for three more, although pull
requests merged then.

## Why we asked

AI agents mostly write our app, Ontology Atlas, in which people and agents keep one map of a codebase. A main session
talks with the person, hands out work to helper agents and merges the result. It also edits some files itself. We
wanted to cut cost where it is, not where we guessed it was.

## How we tested

Read-only scripts counted the local Claude Code transcripts of this repository for the 14 days to 2026-12-22, 21:57
KST. Test runs of the agents themselves were left out.

We used list prices per million input tokens: $4 for Claude Opus 5.5 and 5.6, $2 for Claude Sonnet 5.5. Output costs 5
times as much as input. A reply is one answer of the model, with its tool calls, and the scripts sorted each reply by
patterns in the tools it called.

At each reply the model reads the whole conversation again. What it has read before comes from a cache, at 0.05 times
the input price. Writing new text to the cache costs 1.25 times the input price if it is kept for five minutes, and
twice the input price if it is kept for an hour.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Code 2.1.355, a repository of 13,368 tracked
files. We did not read the load.

## What we found

Helper agents of all kinds cost $2,378. The coding agents, which are one kind, took about $1,381 of it. The rest went
to other kinds, such as agents that review, plan or look things up. Main sessions cost about $1,017. For the coding agents and for the main sessions, reading the conversation again was
more than half of the cost. Each share is a part of its own column:

| What was paid for | Coding agents | Main sessions |
|---|---|---|
| Reading the conversation again from the cache | $723 (52%) | $552 (54%) |
| Writing new text to the cache | $332 (24%) | $293 (29%) |
| Writing replies | $326 (24%) | $172 (17%) |
| **All** | **$1,381** | **$1,017** |

The scripts first gave $906 for the main sessions, because they priced the one-hour cache as the five-minute one. The
table has the corrected figures.

### Coding agents

Of their 22,338 replies, 21,072 (94%) made exactly one tool call, and each of them read the whole conversation again.
Joining calls would save less than that suggests, because new text and replies still have to be paid for. Suppose that no reply that only reads, and is followed by another such reply, had to
read the conversation again. That would save at most 13%. Half as many replies
of every kind would save at most 26%.

Our first count said that 41% of the cost came before an agent's first edit. It had missed the edits made through the
shell. The right share is 13% ($183). Most of the cost, $1,080 (78%), lies between the first and the last edit, and
$118 (9%) after it.

In 57 of the 164 runs, a further message came from the main session or another agent while the agent was running. The
cost after such a message was $399 (29%), and $197 of that (14%) followed a review that had found defects. Some
messages brought new work, so this is not all rework.

In 110 replies the cache was lost: they wrote again over 30% of what the reply before them had stored. That cost about
$107 (7.8%). We did not establish why.

### Main sessions

Merging, waiting and watching checks cost $211 (21%). The largest parts were looking at check runs and their logs
($61) and reading the log of a merge in progress ($50). $65 of the $211 went on replies that came straight after
another reply of the same kind.

Editing files themselves cost the main sessions $145 (14%). Ten of the 35 sessions held 90% of the cost. Some
conversations grew beyond 200K tokens. Reading the part above that again cost $118.

## What we changed

A rule now tells a main session to run a merge in the background and not to watch it (commit `3e86555649`). Our
records call this "adopted", which means only that the rule is in place.

## What this does not show

- We cannot say how much is waste. The savings are upper limits, and they overlap.
- We give no cost per pull request. The transcripts hold no cost for 8 to 10 or 18 December (UTC) and only ~$16 for 15
  to 17, yet pull requests merged on those days. Work in other tools or profiles is not counted.
- The kinds of work are approximate. Words in the text sorted messages and commands.
- The totals are not exact. The transcripts grew while we counted, and this session's were among them. Two outputs can
  differ by a few dollars or replies.
- These are list prices, and not what was billed. The $1,381 also prices two Sonnet 5.5 runs as Opus. The table by
  role below prices them right and adds up to $1,377.
- This is one repository, one machine and one window, and we wrote both the scripts and the agents.

## Details

### Helper agents by role and model: $2,378

Each cell gives runs and cost. The script printed its 24 largest rows, which add up to $2,360. The other ~$18 is not
broken down. Five roles were renamed during the two weeks, so they stand here twice.

| Role | What it does | Opus 5.5 | Opus 5.6 | Sonnet 5.5 |
|---|---|---|---|---|
| `implementer` | Writes the code | 160, $1,364 | 2, $9 | 2, $4 |
| `code-reviewer` | Reviews a change | 66, $224 | | |
| `investigator` | Earlier name of `bug-fixer` | 20, $163 | | |
| `general-purpose` | No role of ours | 20, $96 | 14, $17 | 36, $15 |
| `spec-writer` | Earlier name of `product-planner` | 20, $101 | | |
| `product-planner` | Decides what is worth building and writes its spec | 19, $69 | | |
| `bug-fixer` | Finds and repairs the cause of a failure | 9, $67 | | |
| `claude` | No role of ours | 3, $60 | | |
| `web-researcher` | Answers a question from public sources | 14, $28 | 10, $27 | |
| `repo-inspector` | Audits the repository | 15, $30 | 4, $7 | |
| `design-reviewer` | Reviews screens | 12, $33 | | |
| `tech-writer` | Writes posts such as this one | 8, $6 | 3, $8 | |
| `researcher` | Earlier name of `web-researcher` | 14, $10 | | |
| `work-splitter` | Divides a change among agents | 3, $9 | | |
| `slice-planner` | Earlier name of `work-splitter` | 3, $5 | | |
| `content-designer` | Chooses the words on a screen | 5, $4 | | |
| `auditor` | Earlier name of `repo-inspector` | 3, $4 | | |

### Six roles, reply by reply

A cell with a colon gives replies, then their cost and its share of the role's total. An edit is a call of an edit
tool, or a shell command that writes a file. The runs are those under the names in the table: runs under an earlier
name of a role are not in it. Input that did not pass through the cache rounds to $0 (0%) in every role.

| Count | `implementer` | `code-reviewer` | `product-planner` | `bug-fixer` | `repo-inspector` | `web-researcher` |
|---|---|---|---|---|---|---|
| Runs | 164 | 68 | 19 | 9 | 19 | 24 |
| Replies | 22,338 | 3,489 | 853 | 1,056 | 817 | 829 |
| Total | $1,381 | $226 | $69 | $67 | $38 | $54 |
| Before the first edit | $183 (13%) | $144 (64%) | $21 (30%) | $14 (20%) | $23 (61%) | $41 (75%) |
| First to last edit | $1,080 (78%) | $53 (23%) | $26 (37%) | $47 (71%) | $10 (25%) | $5 (10%) |
| After the last edit | $118 (9%) | $30 (13%) | $22 (33%) | $6 (9%) | $5 (13%) | $8 (15%) |
| Cache reads | $723 (52%) | $75 (33%) | $18 (27%) | $33 (50%) | $13 (34%) | $15 (28%) |
| Cache writes | $332 (24%) | $81 (36%) | $30 (44%) | $17 (26%) | $12 (32%) | $19 (34%) |
| Output | $326 (24%) | $70 (31%) | $20 (29%) | $16 (24%) | $13 (34%) | $21 (38%) |
| Replies that read or search | 10,362: $580 (42%) | 2,427: $139 (61%) | 497: $39 (57%) | 531: $33 (49%) | 389: $14 (38%) | 194: $13 (24%) |
| Replies that edit | 5,136: $385 (28%) | 133: $13 (6%) | 98: $11 (15%) | 132: $10 (15%) | 40: $3 (8%) | 18: $1 (3%) |
| Replies that run checks | 3,216: $177 (13%) | 262: $15 (7%) | 53: $3 (5%) | 167: $9 (14%) | 70: $5 (12%) | 42: $6 (10%) |
| Replies with other shell work | 3,308: $207 (15%) | 627: $54 (24%) | 164: $11 (16%) | 212: $14 (21%) | 310: $15 (41%) | 562: $33 (60%) |
| Replies with text only | 316: $31 (2%) | 40: $5 (2%) | 41: $5 (7%) | 14: $1 (2%) | 8: $1 (2%) | 13: $2 (3%) |
| Replies with 0 tool calls | 316 | 40 | 41 | 14 | 8 | 13 |
| Replies with 1 tool call | 21,072 | 3,189 | 714 | 997 | 721 | 410 |
| Replies with 2 tool calls | 821 | 192 | 71 | 38 | 55 | 140 |
| Replies with 3 tool calls | 98 | 43 | 11 | 6 | 21 | 93 |
| Replies with 4 tool calls | 25 | 19 | 11 | 1 | 7 | 44 |
| Replies with 5 or more tool calls | 6 | 6 | 5 | 0 | 5 | 129 |
| Replies that only read, followed by another such reply | 6,738: $375 (27%) | 1,982: $110 (49%) | 347: $27 (39%) | 382: $24 (35%) | 280: $9 (25%) | 91: $5 (10%) |
| Cache reads in those replies | $179 (13%) | $40 (18%) | $6 (9%) | $10 (15%) | $5 (12%) | $2 (3%) |
| Replies before the first edit, median | 20 | 36 | 21 | 35 | 19 | 22 |
| Conversation at the start, median tokens | 20,541 | 19,429 | 26,042 | 24,777 | 21,660 | 22,126 |
| Largest conversation, median tokens | 223,788 | 151,762 | 134,096 | 209,113 | 122,354 | 150,033 |
| Cache-read share of input tokens | 98.2% | 95.9% | 93.9% | 98.0% | 96.4% | 95.3% |
| Replies that lost the cache | 110: $107 (7.8%) | 28: $25 (11.2%) | 20: $16 (22.7%) | 6: $6 (9.5%) | 0: $0 (0.0%) | 0: $0 (0.0%) |
| Most that half the replies would save | 26% | 17% | 13% | 25% | 17% | 14% |

### Messages to a running coding agent

| Cost of the coding agents | |
|---|---|
| Before any further text | $845 |
| After a message | $399 (29%) |
| After other text | $137 |

| What the message was about | Messages | Cost after it | Share |
|---|---|---|---|
| A review found defects | 52 | $197 | 14% |
| A conflict, or the main branch had moved | 12 | $51 | 4% |
| A result on design or wording | 14 | $49 | 4% |
| Other | 11 | $39 | 3% |
| A decision or the next piece of work | 12 | $33 | 2% |
| Cut off: network, restart, limit | 5 | $17 | 1% |
| A failed check | 9 | $15 | 1% |

The runs also held 118 notices from their own background jobs, 61 reminders, 33 automatic summaries, 33 other texts
and 2 interruptions.

### Main sessions: 35 sessions, 12,336 replies

The scripts price every cache write at the five-minute rate. All those of the main sessions were of the one-hour kind,
and all those of helper agents of the five-minute kind. The costs that five test runs reported themselves match only
at twice the input price for the one-hour kind. We ran the scripts for the main sessions again at that price, over
12,347 replies by then. The "Corrected" columns hold the result.

| What was paid for | First count | Corrected |
|---|---|---|
| **All** | $906 | $1,017 |
| Cache reads | $552 (61%) | $552 (54%) |
| Cache writes | $183 (20%) | $293 (29%) |
| Output | $171 (19%) | $172 (17%) |

| Kind of work | Replies | First count | Corrected |
|---|---|---|---|
| Read and look | 4,259 | $275 (30%) | $309 (30%) |
| Merge, wait, watch checks | 2,351 | $185 (20%) | $211 (21%) |
| Talk with the person | 1,944 | $135 (15%) | $148 (15%) |
| Edit files itself | 1,491 | $131 (14%) | $145 (14%) |
| Brief or message agents | 784 | $71 (8%) | $78 (8%) |
| Run checks itself | 1,040 | $70 (8%) | $78 (8%) |
| Other tools | 467 | $39 (4%) | $48 (5%) |

| Length of the conversation | Replies | First count | Corrected |
|---|---|---|---|
| Under 100K tokens | 587 | $27 (3%) | $35 (3%) |
| 100K to 200K | 4,337 | $272 (30%) | $323 (32%) |
| 200K to 300K | 4,627 | $349 (38%) | $380 (37%) |
| Over 300K | 2,785 | $258 (28%) | $280 (28%) |

Terminal sessions were 21 of the 35 ($888), desktop ones 2 ($15) and scripted ones 12 ($3). Reading again what lay
above 100K tokens cost $312. Writing a whole conversation to the cache again cost $30 ($49 corrected).

| Merging, waiting, watching checks | Replies | First count | Corrected |
|---|---|---|---|
| Look at check runs or their logs | 569 | $50 | $61 |
| Read the log of a merge in progress | 597 | $44 | $50 |
| Sleep | 411 | $29 | $31 |
| Ask for the state of a pull request | 168 | $16 | $20 |
| Work on a branch that joins several changes | 224 | $15 | $16 |
| Create or edit a pull request | 178 | $14 | $14 |
| Other GitHub calls | 94 | $9 | $10 |
| Other | 78 | $6 | $6 |
| Start a merge | 29 | $2 | $2 |
| *Of these, straight after another such reply* | *851* | *$59* | *$65* |

The next table adds up to more than "Read and look" above. We did not note why.

| Reading and looking | Replies | First count | Corrected |
|---|---|---|---|
| Search or print source | 2,435 | $160 | $179 |
| Read the output of a job or an agent | 912 | $63 | $69 |
| State of the repository | 844 | $60 | $67 |
| Read a file | 390 | $26 | $30 |
| Other | 413 | $25 | $28 |
| Read a diff | 268 | $17 | $18 |

### Counts we got wrong first

- **Cost before the first edit: 41%.** The first script put $565 of the coding agents' cost there, because it missed
  edits made through the shell. Counting those gives $183 (13%), and the median first edit moves from reply 46 to 20.
- **Runs that were continued.** The first count, 109 on a rerun, included automatic summaries and notices. A second
  one skipped entries marked as automatic and found 27 runs and $241 (17%). Sorting by who sent the text gives 57.
- **Cost per pull request.** We divided $3,284 by 177, about $18.55. But 177 counts only commits on the main branch
  whose title says that they merge a pull request. GitHub lists 601 merged, which gives about $5.46 each. We trust
  neither, for the reason under the limits.

## Sources

- The output of the counting scripts: cost by role and model, replies and cache by role, messages to coding agents and
  their reasons, cost of the main sessions, and their waiting. The transcripts are not public.
- Reruns on the same evening: the scripts for the main sessions at the one-hour price, the first versions of the
  scripts for coding agents, and counts of cache writes by kind and of cost by day.
- Pull requests: GitHub's list of merged ones and the history of the main branch, 2026-12-08 to 2026-12-22, 22:00 KST.
- The new names of the five roles: the spec `2026-12-19-agent-one-team`.
- An earlier count: [lead tokens per landed pull request](2026-12-20-lead-tokens-per-landed-pr.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
