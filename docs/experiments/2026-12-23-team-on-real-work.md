---
title: An agent that checked three reviews found a serious fault that all three had missed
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

# An agent that checked three reviews found a serious fault that all three had missed

## In short

A team of AI agents built and reviewed one real change to our app. We wanted to see what its reviews find outside a
test. Three reviewers read the change, each from its own viewpoint, and a fourth checked and joined their reports. We
did this twice. The first list had 5 serious faults. All three reviewers had missed one of them, and the fourth had
found it. The second list, for a larger version of the change, had 1.

The change is merged, and nobody reviewed the last repairs. Whether a serious fault got through is open. We will
count those found by 2027-01-06, 14 days after the merge. This is one run of one job, without a comparison.

## Why we asked

Our desktop app, Ontology Atlas, lets people work with AI agents. It installs the agents, signs people in, and repairs
or removes both. In versions we had shipped, two buttons, Remove and Reconnect, also deleted the person's past chats.

That had to be repaired, and it gave us a real job for the team. We had tried these reviews [on
tests](2026-12-22-review-by-places-exam.md).

## How we tested

At 07:50, before the work began, we wrote down how to do it and how to judge it:

- One agent writes everything and repairs everything.
- Three reviewers work alone. One looks from the side of the person, one at time and machines, and one from the side of
  whoever gains when the change fails. A fourth checks and joins their reports.
- If a serious fault from this change turns up within 14 days of the merge, the method is not enough.
- If the reviewers find nothing real, one of them might have been enough.
- Cost alone decides nothing.

We did not keep to the first point. To save time, three agents wrote code in parallel. We also added one that plans
features, one that designs screens and one that writes the texts in the app.

A fault was serious if it loses or misstates a person's data, reveals something without consent, or blocks the person.
All counts come from the list that the fourth reviewer joined.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, and 13,541 tracked files, on 2026-12-23 from 07:51 to
11:54 KST. That is 243 minutes, with one interruption. Every agent in the cost table under "Details" ran on Claude
Opus 5.6. We did not record the load.

## What we found

The second list had fewer serious faults, but it is no before and after, because the second review read more code. The
table counts the findings in the list that the fourth reviewer joined each time:

| Joined list | Serious | Medium | Low | All |
|---|---|---|---|---|
| First review | 5 | 9 | 6 | 20 |
| Second review | 1 | 12 | 11 | 24 |

Our mark for the whole method, no serious fault within 14 days, is still open. The rule about finding nothing real does
not apply, because the reviewers did find real faults.

### What the fourth reviewer added

In the first review, the fourth reviewer found one serious fault that the other three had all missed. Some people sign in
to an agent once for the whole computer, and their chats already worked. The first version of the change took that
working chat away from them.

In the second review, no single reviewer reported a serious fault. Two had called a stuck sign-in button a medium one.
The fourth followed it further and saw that chats could stay blocked for ten minutes. The first list had held the same
button as medium.

The viewpoints did differ in what they saw. Of the first 20 findings, 13 came from only one of the three reviewers: 6
from the person's side, 4 from time and machines, and 3 from the side of whoever gains. In the second review it was 5, 6
and 6 of 24.

### What use and the other agents added

The main session, the agent that hands out the work, used the app itself, with real installs in empty home folders. It
met six problems. Five of them went into the second list, and no reviewer had reported those.

Only the agent that designs screens said that Remove deleted without asking. It later refused three of nine screens.
The planning agent listed ten uncomfortable moments for a person and took back three of its own proposals. The agent
that writes texts changed five of the app's texts, and one of those had said something false.

### Repairs that were wrong

The fourth reviewer replaced or dropped eight of the repairs that the others proposed in the first review, and five in
the second. It also found four decisions of the main session that would have made the screen say something untrue.

Three repairs that we had accepted still went wrong:

- **Try again.** The repair made this button end a sign-in that was waiting. The designing agent objected that this cuts
  off a person who is just signing in. The button now rests in the meantime.
- **Cancel.** It did nothing in the first moments.
- **The Remove dialog.** It said that the Node.js® runtime would be deleted, even when that was the person's own copy,
  which stays.

### What the reviews did not see

After the reviews, the checks on GitHub failed three times, for five causes. Two were tests that expected the paths of a
Mac on Windows. The others were a setting of the checks on Linux, a rare older fault in the search index, and a list that
the main session had not updated. No reviewer had named any of them. None was a fault in the new setup code.

### What it cost

The agents cost $117.09, and $26.61 of that went to the two reviews. The main session cost another $19.88.

## What we changed

Pull request #4961 holds the work and was merged at 13:22 KST the same day. Decision `2984c40f` says that past chats
stay. After the last repairs, the main session used the app again in four situations instead of asking for a third
review. All four passed. Three past chats from release 2.17.13 came through the update and Remove unchanged.

## What this does not show

- That this team does better than another. Nobody else did the job.
- That nothing serious is left. No reviewer read the last repairs, and the main session only used them.
- How this compares with the first version of the same feature, which our plan had asked for. The 51 faults of that
  version came from a prepared list, and ours came from reviews.
- How often an agent said "done" when it was not. Nobody counted.
- An independent view. Every agent is the same model, and most findings came from reading the code and not from running
  it.
- Other systems. Nobody signed in for real, and nobody used Windows or Linux by hand.

## Details

The cost of each agent in dollars, and its time where the log has it:

| Work | Dollars | Seconds |
|---|---|---|
| First coding agent: writing, repairs, merging | 44.00 | 1,159; 6,584; 2,085 |
| Coding agent for the chat: writing, repairs of the screen | 15.43 | 2,381; 1,734; 509 |
| Coding agent for the installs | 11.93 | not in the log |
| First review: person, time, whoever gains | 3.18; 2.96; 2.29 | 402; 383; 337 |
| First review: fourth reviewer | 3.45 | 651 |
| Second review: person, time, whoever gains | 3.45; 3.71; 3.30 | 390; 507; 545 |
| Second review: fourth reviewer | 4.27 | 614 |
| Planning, designing, writing texts | 2.84; 6.95; 6.54 | last looks of the latter two: 109; 67 |
| Agent that repaired stalled tests | 2.79 | 1,525 |

Dollars are token counts at the prices this repository uses. Left out are the agent that wrote this post, a short lookup
on another model, and the work of the main session after the pull request was opened. The 1,159 seconds start after the
interruption.

## Sources

- The rules, the log, the review reports and the notes of the main session. They are not public.
- Pull request #4961, merged as `995d7bf026`, and its check runs.
- The versions that were reviewed, `808606d302` and then `adaf4e380f`, the repair that was replaced, `6cf4080439`, and
  the one of the Remove dialog, `99c28da3fa`.

Where the reports and the log differ, we follow the reports. The log counts six repairs replaced in the second review,
and the report five.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-23, except where it names a later day.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
