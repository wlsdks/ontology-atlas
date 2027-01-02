---
title: Reviews of repairs that had passed every check listed 40 findings, 15 of them serious
doc_type: experiment
status: historical
area: agents
id: 2026-12-23-reading-repairs-again-until-nothing-serious-is-left
date: 2026-12-23
subjects:
  - code-reviewer
  - implementer
  - review formation
  - finisher
method: audit
metrics:
  runs_per_arm: 1
  slices: 7
  review_findings: 40
  review_findings_high: 15
  review_findings_medium: 22
  review_findings_low: 3
  repeat_review_findings: 16
  repeat_review_findings_made_by_repair: 6
  repeat_review_findings_false_message_by_repair: 2
  max_readings_per_slice: 3
  repairs_not_reread: 8
  builder_stalls: 3
  builder_stall_min_max: 107
  cost_usd: 102.54
  cost_usd_builds: 73.26
  cost_usd_builds_after_review: 28.19
  cost_usd_reviews: 29.28
verdict: fixed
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
  models: "lead: opus xhigh; implementer: opus high; implementer: sonnet high; code-reviewer: opus high"
  ci_runner: none
  base_commit: "7e6b12cd842301bc696a628a3156ea22588e6149"
links:
  - docs/experiments/2026-12-23-what-reviews-find-in-changes-that-shipped-a-defect.md
  - 51798a50-bc06-4a3b-88ad-0e2199e1649a
---

# Reviews of repairs that had passed every check listed 40 findings, 15 of them serious

## In short

In one night of work, AI agents repaired known defects in our app. Each part of the work passed its checks before another
agent reviewed it. We wanted to know what such a review still finds, and what a second one finds in the repairs that
follow. The reviews listed 40 findings, 15 of them serious. Of the 40, 16 came from reviewing a part again, and the
repairs themselves had made at least 6 of those.

We went on until no serious finding was open. But nobody reviewed the last repairs, so we cannot say that nothing serious
is left. This was real work and not a test: each review ran once, with nothing to compare it with.

## Why we asked

[An earlier test](2026-12-23-what-reviews-find-in-changes-that-shipped-a-defect.md) had reviewed old changes to our
app again and left us with real defects to repair. The app, Ontology Atlas, keeps a map of a codebase for people and
AI agents, and agents also write and review its code. A repair is a change too, and it can bring a defect of its own.
We had not measured what our repairs bring.

## How we tested

The work had seven parts, each done by one agent on a branch of its own. Four parts repaired 14 old defects and two
repaired 13 more. The seventh repaired what the first review had found. Three of the parts come up below:

- **The own-key agent** is an agent in the app that runs on a person's own API key.
- **The "Still true" button** lets a person confirm that a part of the map still fits the code.
- **Waiting requests** are work handed to an agent that is still starting. A request has to be sent once, or the
  person has to be told that it was not. Two agents worked on this, one after the other.

Before each review, the part passed its own checks, and the main session, which hands out the work, read it. Some
reviews had one reviewer. Others had four: one looked from the side of the person, one at time and machines, one from
the side of whoever gains when the change fails, and the fourth checked and joined their reports.

A finding was serious ("high") if the fault loses or misstates a person's data, sends or exposes something without
consent, or blocks the person. We stopped when no serious finding was open.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Code 2.1.355, and 13,438 tracked files, on
2026-12-23 from 00:21 to 03:51 KST. The reviewers and five of the coding agents ran on Claude Opus 5.6, two coding agents
on Claude Sonnet 5.6, all at effort `high`. Costs are token counts from the transcripts at published API prices.

## What we found

Every kind of review found something, although three of the first four parts had no finding. The second review of the
waiting requests listed 6 serious findings, as many as the first reviews of two other parts together. Each row counts
the findings of one kind of review, and the cost is what those reviewers used:

| Review | Of | Findings | Serious | Medium | Low | Cost |
|---|---|---|---|---|---|---|
| First, one reviewer | the first four parts | 6 | 2 | 4 | 0 | $3.61 |
| First, four reviewers | own-key agent, "Still true" | 18 | 6 | 9 | 3 | $13.58 |
| Second, by the fourth reviewer | "Still true" | 3 | 0 | 3 | 0 | $2.70 |
| Second, by the fourth reviewer | own-key agent | 4 | 0 | 4 | 0 | $3.95 |
| Second, by a new reviewer | waiting requests | 8 | 6 | 2 | 0 | $2.99 |
| Third, by the same reviewer | waiting requests | 1 | 1 | 0 | 0 | $2.45 |
| **All** | | **40** | **15** | **22** | **3** | **$29.28** |

Neither the coding agents nor the main session refuted any finding. At least five of them are not new: they are the
part of an earlier finding that its repair had left open.

The repairs brought faults of their own. In the second reviews, they had made 3 of the 4 findings in the own-key agent
and 2 of the 3 in "Still true". Each of the other two was an earlier finding whose repair had left one case open. Of
the 8 in the waiting requests, repairs had made one. In two more, a repair had put a false message on an older loss,
and the other five were already on `main`. Nobody checked whether the finding of the third review was on `main` as
well.

### One request that got lost again and again

A request that waits for an agent was kept in several places: on the screen, in the panel of the chosen tool, and as a
copy in the panel of the tool chosen before. A person presses a button while the agent is busy, and then picks another
tool.

| Version | What happened to the request |
|---|---|
| `main`, before the repairs | It was sent once, as it should be |
| After the first repairs | It vanished without a word. The first review had read this code and not named it. The second did |
| After the next repair | It was lost if the person also left the screen and came back before picking the other tool. The third review found this |
| After the last repair | It moves to the tool the person picked |

### One fault that only use showed

After the last review, the main session tried the feature in a browser test. It pressed the button, left the screen, let
the agent fail and came back. A message had just said that nothing was sent. The screen still said that the agent was
writing, and its button was off.

The code on `main` had the same fault. We wrote a test for it, which failed for five ways of getting into this state.
No reviewer had named the fault. The reviews had read the code of the request, and not the other screen that was
watching it.

### What it cost

All of this cost $102.54: $73.26 for the coding agents and $29.28 for the reviews. Of the $73.26, $28.19 was work done
after a review.

## What we changed

The repairs are on one branch (`bcedec8af7`), which was not merged when we wrote this. The post brings no new rule.
Decision `51798a50` already said when a review is required.

## What this does not show

- What a second review is worth. No part of the work went without one for comparison.
- That nothing serious is left. No independent reviewer read the last repairs, which answer seven medium findings in the
  own-key agent and "Still true", and the last serious one in the waiting requests.
- Why the waiting requests took three reviews. The state kept in several places fits the example, but we did not test it.
- That Sonnet writes code as well as Opus. Two parts done by Sonnet got no finding, but the parts differed, and one
  reviewer read them once. That same review missed a serious fault in another part.
- How the installed app behaves. Nobody used it, and nobody tried Windows.
- An independent view. All agents are from one model family.
- The full cost, because the main session's own is not included.

## Details

**The fourth reviewer.** It did this job once, and joined 25 findings into 18. Inside one of them it found a serious
fault that the other three had missed and that the repair had made: a project connected to one folder could be moved to
another without asking. It also replaced five proposed fixes that would have left a fault or made one. Its first review
cost $3.45.

**Coding agents before and after the review.** Repairs made the work longer, and hardly changed the price of a turn in
two of three cases. In the third, a turn became cheaper:

| Work on | Cost before the review | At the end | Per turn, before and after | Largest context, before and at the end |
|---|---|---|---|---|
| Own-key agent | $11.48 | $25.21 | $0.14, $0.15 | 365K, 365K |
| "Still true" | $11.47 | $19.74 | $0.15, $0.14 | 364K, 367K |
| Waiting requests, second agent | $8.88 | $15.07 | $0.22, $0.13 | 354K, 361K |

The context was near its peak before any repair. The first agent on the waiting requests reached 365K without one, for
$6.00. The two parts done by Sonnet cost $1.75 and $1.44. The part in Rust, done by Opus for $4.05, got no finding from
the same reviewer either.

**Agents that stopped.** Three times, with two of the coding agents, the result of a command never came back. The main
session noticed after 1 h 47 min, 40 min and 6 min. The status still said that the agent was running, but its transcript
had stopped changing. Stopping the agent and sending it a message brought it back with its context.

## Sources

- The review reports, the instructions and the transcripts, in our local archive of runs, which is not public. We
  computed turns, contexts and costs again with the code of `pnpm harness:tokens`. "Before the review" ends when the
  findings reached the coding agent.
- Commits `aeeb96b998` (the first four parts), `ab0784da1f`, `e187b25142`, `8190c14c57` (the waiting requests) and
  `bcedec8af7` (the fault found by use).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-23, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
