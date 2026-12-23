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
  cost_usd: 117.09
  cost_usd_reviews: 26.61
  cost_usd_leads: 19.88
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
second, of a larger change, 1. Whether one escaped is open: we count on 2027-01-06.

One run, one task, no control group.

## Why it mattered

Atlas, a desktop app, installs AI agents, signs people in, and repairs or removes both. Shipped versions
deleted past chats on Remove and Reconnect. We had tested these reviews on exams.

## Method

**The rule,** fixed at 07:50, before work began:

- One builder makes and repairs everything. Three reviewers work alone, one place each: the person; time and
  machines; whoever gains when it fails. A fourth checks and joins their reports.
- One serious fault from this change found within 14 days of the merge means the method is not enough.
- If reviewers find nothing real, one might have sufficed.
- Cost alone decides nothing.

**Departures.** To save time, three builders worked in parallel. A planner, a designer and a content-designer
were added.

**Counting.** Serious: loses or misstates a person's data, reveals something without consent, or blocks them.
Counts come from the fourth's joined list.

**Environment.** One Apple M5 Pro Mac, macOS 27.2.1, 13,541 tracked files, 2026-12-23, 07:51 to 11:54 KST (243
minutes, one interruption). Every agent below was Claude Opus 5.6. Load was not recorded.

## Results

**Cost.** The agents cost $117.09, the two reviews $26.61 of it; the lead cost $19.88 more.

| Work | Dollars | Seconds, where logged |
|---|---|---|
| First builder: build, repairs, merging | 44.00 | 1,159; 6,584; 2,085 |
| Chat builder: build, screen repairs | 15.43 | 2,381; 1,734; 509 |
| Install builder | 11.93 | |
| Review 1: person, time, gainer | 3.18; 2.96; 2.29 | 402; 383; 337 |
| Review 1: fourth | 3.45 | 651 |
| Review 2: person, time, gainer | 3.45; 3.71; 3.30 | 390; 507; 545 |
| Review 2: fourth | 4.27 | 614 |
| Planner, designer, content-designer | 2.84; 6.95; 6.54 | last looks of the latter two: 109; 67 |
| Bug-fixer, stalled tests | 2.79 | 1,525 |

Dollars: token counts at the repository's prices. Left out: this post's writer, a short lookup on another
model, and the lead's work after the pull request opened. The 1,159 seconds start after the interruption.

**The two reviews**

| Joined list | Serious | Medium | Low | All |
|---|---|---|---|---|
| First | 5 | 9 | 6 | 20 |
| Second | 1 | 12 | 11 | 24 |

The second read more code, so this is no before and after.

**Three alone against the fourth**

- *First review.* The fourth found one serious fault that all three had missed: the first build took a working
  chat from people whose sign-in covers the whole computer.
- *Second review.* No reviewer reported a serious fault. Two rated a stuck sign-in button medium; the fourth
  followed it to chats that could stay blocked for ten minutes. The first list had that as medium.
- *Each place counted.* Only one of the three reported 13 of the first 20: person 6, time 4, gainer 3. In
  the second it was 5, 6 and 6 of 24.

**Planner, designer, content-designer.** The planner listed ten uncomfortable moments and overturned three of
its own proposals. Only the designer said that Remove deleted without asking; it later refused three of nine
screens. The content-designer changed five texts, one false.

**The lead, using the app.** With empty homes and real installs, the lead met six problems. Five entered the
second list; no reviewer reported them.

**Repairs wrong or replaced**

- The fourth replaced or dropped eight of the reviewers' proposed repairs, then five, and found four lead
  decisions that would have made the screen untrue.
- One accepted repair was built, then replaced: Try again ended a waiting sign-in. The designer objected that
  this cuts off a person signing in; the button now rests meanwhile.
- Two accepted repairs had gaps: Cancel did nothing in the first moments, and the Remove dialog named Node.js®
  even when the person's own copy would stay.

**After the reviews, GitHub's checks** went red three times, on five causes: two tests that expected a Mac's
paths on Windows, a Linux lane setting, a rare older fault in the search index, and a list the lead had not
updated. No reviewer had named any; none was a fault in the new setup code.

**Against the rule.** The first mark is open. The reviewers found real faults, so the second does not apply.

## What we changed

Pull request #4961, merged at 13:22 KST the same day, holds the work; decision `2984c40f` keeps past chats.
After the last repairs the lead used the app again in four situations, instead of a third review; all passed.
Three past chats from release 2.17.13 survived the update and Remove unchanged.

## What it does not show

- **That this team beats another.** Nobody else did the job.
- **That nothing serious is left.** No reviewer read the last repairs; the lead only used them.
- **How it compares with the feature's first version,** as the rule planned: its 51 faults came from an answer
  key, ours from reviews.
- **How often a builder's "done" was untrue.** Nobody totalled it.
- **An independent view.** Every agent is one model. Most findings were read in code, not run.
- **Other systems.** Nobody signed in for real, or used Windows or Linux by hand.

## Sources

The rule, log, review reports and lead's notes; pull request #4961, merged as
`995d7bf026`, and its check runs. Reviewed: `808606d302`, then `adaf4e380f`; replaced repair: `6cf4080439`.

Where they differ, the reports win over the log, which counts six repairs replaced in the second review
(report: five).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its respective owner.
