---
title: Green repairs still held 40 review findings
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

# Green repairs still held 40 review findings

## Question

When agents repair known defects and every check passes, what does a review still find, and what does a
second one find in the repairs? In one night's work, 40 findings, 15 of them high. Of the 16 that came from
reading a slice again, repairs had made at least 6.

This is one piece of real work, not a trial: each review ran once, with nothing to compare it with.

## Why it mattered

[Our last post](2026-12-23-what-reviews-find-in-changes-that-shipped-a-defect.md) left live defects to
repair. A repair is a change too, and we had not measured what repairs bring.

## Method

**Work.** Seven slices; a slice is one branch with one builder agent. Four repaired 14 old defects, two
repaired 13 more, and the seventh repaired what the first review found. Three names matter below:

- **Key agent:** an agent that runs on a person's own API key.
- **Still true:** a button that certifies that a part of the map still fits the code.
- **Requests:** work handed to an agent that is still starting is sent once, or the person is told it was
  not. Two builders, one after the other.

**Reviews.** Before each, the slice passed its own checks and the lead agent read it. "High" loses or
misstates a person's data, sends or exposes something without consent, or blocks them. The three places are
separate reviewers for the person, for time and machines, and for whoever gains when it fails; a fourth
checks and joins their reports. We stopped when no high finding was open.

**Environment.** One Apple M5 Pro Mac, macOS 27.2.1, Claude Code 2.1.355, 13,438 tracked files, 2026-12-23
00:21 to 03:51 KST. Reviewers and five builders ran on Claude Opus 5.6, two builders on Claude Sonnet 5.6,
all at effort `high`. Costs are transcripts at published API prices.

## Results

**Every reading found something.**

| Reading | Of | Findings | High | Medium | Low | Cost |
|---|---|---|---|---|---|---|
| One reviewer | first four slices | 6 | 2 | 4 | 0 | $3.61 |
| Three places and a fourth | key agent, Still true | 18 | 6 | 9 | 3 | $13.58 |
| Second, by the fourth | Still true | 3 | 0 | 3 | 0 | $2.70 |
| Second, by the fourth | key agent | 4 | 0 | 4 | 0 | $3.95 |
| Second, fresh reviewer | requests | 8 | 6 | 2 | 0 | $2.99 |
| Third, same reviewer | requests | 1 | 1 | 0 | 0 | $2.45 |
| **All** | | **40** | **15** | **22** | **3** | **$29.28** |

Neither builders nor lead refuted any. At least five are the part of an earlier finding that its repair left
open.

**Repairs made new faults.** They made 3 of the 4 second findings in key agent and 2 of the 3 in Still true;
the other two were earlier findings still open in one case. Of the 8 in requests, repairs had made one, and
in two more had put a false message on an old loss; five were already on `main`. Nobody compared the third
reading's finding with `main`.

**One request, three readings.** A waiting request lived in several places: the screen, the chosen tool's
panel, and a copy in the panel of the tool chosen before.

1. A person presses a button while the agent is busy, then picks another tool. `main` sent the request once.
   After the first repairs it vanished without a word. The first review had read that code and not named it;
   the second reading did.
2. That was repaired. The third reading added a step: leave the screen, come back, then pick the other tool.
   The request was lost again.
3. The last repair moves the request to the tool the person picked.

**The fourth reviewer, once.** It joined 25 findings into 18 and, inside one, found a high fault that all
three had missed and the repair had made: a project connected to one folder could be moved to another without
asking. It also replaced five proposed fixes that would have left or made a fault. Its first reading cost
$3.45.

**Repairs added turns, not dearer turns.**

| Builder | Cost before review | At the end | Per turn, before and after | Largest context, before and at the end |
|---|---|---|---|---|
| Key agent | $11.48 | $25.21 | $0.14, $0.15 | 365K, 365K |
| Still true | $11.47 | $19.74 | $0.15, $0.14 | 364K, 367K |
| Requests, second | $8.88 | $15.07 | $0.22, $0.13 | 354K, 361K |

Work after a review was $28.19 of the $73.26 spent on builders. Context was near its peak before any repair,
and the first requests builder reached 365K without one, for $6.00.

**Two Sonnet slices got no finding.** They cost $1.75 and $1.44. The same reviewer found nothing in the Rust
slice either, built by Opus for $4.05.

**Three stalls, two builders.** A command's result never came back; the lead noticed after 1 h 47 min, 40 min
and 6 min. The status still said running, but the transcript file had stopped changing. Stopping the builder
and messaging it again resumed it with its context.

**Using it found one more.** After the last reading the lead pressed the button in a browser test, left,
let the agent fail and came back. The screen still said that the agent was writing, with the button off,
though a message had just said that nothing was sent. `main` did it too. Five ways into it failed a new test;
no reviewer had named it. The reviews had read the request, not the other screen that was watching it.

## What we changed

The repairs are on one integration branch (`bcedec8af7`), unmerged at the time of writing. Decision
`51798a50` already said when a review is due; this post brings no new rule.

## What it does not show

- **What rereading is worth.** No arm went without it.
- **That nothing serious is left.** No independent reviewer read the last repairs: of seven medium findings
  in key agent and Still true, and of the last high one in requests.
- **Why requests took three readings.** State in several places fits the example; we did not test it.
- **That Sonnet builds as well as Opus.** The slices differed, one reviewer read them once, and in that
  reading missed a high fault elsewhere.
- **How the installed app behaves.** Nobody used it, or Windows.
- **An independent view.** Builders and reviewers are one model family.
- **The full cost.** The lead's own is not included.

## Sources

Review reports, briefs and transcripts in the local run archive; commits `aeeb96b998` (first four slices),
`ab0784da1f`, `e187b25142`, `8190c14c57` (requests) and `bcedec8af7` (the fault found by use). Turns, contexts and costs were recomputed with
`pnpm harness:tokens` code; "before review" ends when the findings reached the builder.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
