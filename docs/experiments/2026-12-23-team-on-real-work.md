---
title: "Two reviews of one real job: 5 serious faults, then 1"
doc_type: experiment
status: historical
area: formation
id: 2026-12-23-team-on-real-work
date: 2026-12-23
subjects:
  - implementer
  - code-reviewer
  - product-planner
  - product-designer
  - content-designer
  - review formation
method: trial
metrics:
  runs_per_arm: 1
  rounds: 2
  review_findings_round_1: 20
  review_findings_round_2: 24
  review_findings_high_round_1: 5
  review_findings_high_round_2: 1
  review_findings_medium_round_1: 9
  review_findings_medium_round_2: 12
  review_findings_low_round_1: 6
  review_findings_low_round_2: 11
  review_findings_high_missed_by_three_round_1: 1
  review_findings_only_from_app_walk_round_2: 5
  review_repairs_replaced_round_1: 8
  review_repairs_replaced_round_2: 5
  review_agent_s_round_1: 1773
  review_agent_s_round_2: 2056
  wall_min: 243
verdict: inconclusive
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
  models: "lead: opus unrecorded; implementer: opus high; implementer: opus medium; code-reviewer: opus high; product-planner: opus high; product-designer: opus high; content-designer: opus high; bug-fixer: opus xhigh"
  ci_runner: none
  base_commit: "f1e142b16e0643edb1b4a1792cb0c8d03742dd7b"
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4961
  - docs/records/decisions/2026-12-23-removal-keeps-past-chats-2984c40f-9000-40ac-9b5f-add3694a5153.md
  - docs/experiments/2026-12-22-review-by-places-exam.md
  - docs/experiments/2026-12-23-which-places-a-review-needs.md
---

# Two reviews of one real job: 5 serious faults, then 1

## Question

What does our new agent team find on real work? In one job, its first review listed 5 serious faults and its
second, of a larger change, 1. Whether a serious one escaped is open:
we count on 2027-01-06.

One run, one task, no control group.

## Why it mattered

Atlas, a desktop app, installs AI agents, signs people in, and repairs or removes both. Shipped versions
deleted past chats on Remove and Reconnect. We had tested this review on prepared exams.

## Method

**The rule,** fixed at 07:50, before work began:

- One builder makes and repairs everything. Three reviewers work alone, each from one place: the person; time
  and machines; whoever gains when it fails. A fourth checks and joins their reports.
- If one serious fault made by this change turns up within 14 days of the merge, the method is not enough for
  such work.
- If the reviewers find nothing real, one might have been enough.
- Cost alone decides nothing.

**Departures.** To save time, three builders worked on three branches, later merged. The maintainer added a
planner, a designer and a content-designer.

**Counting.** Serious: loses or misstates a person's data, reveals something without consent, or blocks them.
Counts come from the fourth's joined list, never from adding up the reviewers.

**Environment.** One Apple M5 Pro Mac, macOS 27.2.1, 13,541 tracked files, 2026-12-23, 07:51 to 11:54 KST (243
minutes, a short interruption included). Every agent was Claude Opus 5.6; efforts come from the log for two
builders, from settings otherwise. Load was not recorded.

## Results

**Cost.** Tokens are the agent's last context window, not the total billed.

| Work | Tokens | Seconds |
|---|---|---|
| First builder: build; repairs and merging | 250,822; 242,273 | 1,159 (after the interruption); 6,584 |
| Chat builder | 354,160 | 2,381 |
| Review 1: person, time, gainer | 308,629; 287,914; 220,017 | 402; 383; 337 |
| Review 1: fourth | 316,396 | 651 |
| Review 2: person, time, gainer | 351,747; 365,956; 323,474 | 390; 507; 545 |
| Review 2: fourth | 137,626 | 614 |
| Last repairs: core; screens, two turns | 207,914; 308,390; 130,083 | 2,085; 1,734; 509 |
| Bug-fixer, on stalled tests | 184,428 | 1,525 |
| Designer: drawing; last look | 305,085; 86,797 | not logged; 109 |
| Content-designer: wording; last look | 300,929; 341,382 | not logged; 67 |

The rule asked for dollars; the log has none, and nothing for the lead, planner or install builder.

**The two reviews**

| Joined list | Serious | Medium | Low | All |
|---|---|---|---|---|
| First | 5 | 9 | 6 | 20 |
| Second | 1 | 12 | 11 | 24 |

The second read all three branches together: more code, so no before and after.

**Three alone against the fourth**

- *First review.* The fourth found one serious fault that all three had missed: as first built, the
  change took a working chat from people whose sign-in covers the whole computer. It called no finding wrong about the code.
- *Second review.* No reviewer reported a serious fault. Two rated a stuck sign-in button medium; the fourth
  followed it to chats that could stay blocked for ten minutes. The first list had noted that lockout inside a medium
  finding.
- *Each place counted.* Only one of the three had reported 13 of the first 20: person 6, time 4, gainer 3. In
  the second it was 5, 6 and 6 of 24.

**Planner, designer, content-designer**

- The planner listed ten uncomfortable moments; in one, Try again opened an empty conversation. It later
  overturned three of its ten proposals.
- Only the designer said that Remove did not look like a button and deleted without asking. Later it refused
  three of nine screen states; all three were accepted.
- The content-designer found a refused Remove described as a partial one. Its last look changed five texts,
  one of them false.

**The lead, using the app.** With empty homes and real installs, the lead met six problems. Five entered the
second list; none was in a reviewer's report. In one, the first setup button only led to a second with the
same words.

**Repairs that were wrong or replaced**

- The fourth replaced or dropped eight of the reviewers' proposed repairs, then five. It also found four of
  the lead's decisions that would have made the screen untrue.
- One accepted repair was built, then replaced: Try again would end a waiting sign-in. The designer objected
  that this cuts off a person signing in, so the button now rests while that card's sign-in waits.
- Two accepted repairs had gaps. The new Cancel did nothing in the first moments, and the new Remove dialog
  named Node.js® even when the person's own copy would stay.

**Against the rule.** The escape mark is open. The reviewers found real faults, so the second does not apply.

## What we changed

Pull request #4961, unmerged at the time of writing, holds the work; decision `2984c40f` keeps past chats. The
lead then repeated four situations in the app; all passed.

## What it does not show

- **That this team beats another.** Nobody else did the job.
- **That nothing serious is left.** The log records no third review of the last repairs.
- **How it compares with the feature's first version,** as the rule planned: its 51 faults came from an answer
  key, ours from reviews.
- **How often a builder's "done" was untrue.** The rule asked; nobody totalled it.
- **An independent view.** Every agent is one model. Most findings were read in code, not run.
- **Other systems.** No real sign-in was made, and nobody used Windows or Linux by hand.

## Sources

The run's rule and log, both rounds' review reports and the lead's notes, in the local run archive; pull
request #4961 at `ade04b75ed`. Reviewed: `808606d302`, then `adaf4e380f`. Replaced repair: `6cf4080439`.
Single-place counts use the joined lists' labels.

The reports win over the log, which credits a medium finding to the fourth alone (the builder had listed it)
and counts six replaced repairs in the second review (the report names five).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its respective owner.
