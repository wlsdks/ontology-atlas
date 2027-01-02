---
title: A reviewing agent found two faults after the writing agent's own tests had passed
doc_type: experiment
status: historical
area: agents
id: 2026-12-19-defects-only-the-reviewer-caught
date: 2026-12-19
subjects:
  - implementer
  - code-reviewer
  - Unverified tab
  - CI planner
method: incident
metrics:
  defects_caught_by_reviewer: 2
  reviewer_extra_findings: 3
  ci_planner_probe_cases: 5
  unit_shards_timed_out: 3
verdict: fixed
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4692
  - https://github.com/wlsdks/ontology-atlas/pull/4691
  - commit 64946f7057
---

# A reviewing agent found two faults after the writing agent's own tests had passed

## In short

One AI agent wrote a change to our app, and its own tests passed. A second agent, which had none of the first one's
context, then reviewed the change. It found two faults that the tests had not shown: the code had been committed to
the wrong branch, and a request for permission stayed invisible in a hidden tab. It also found three smaller ones.

Both faults were fixed. Our rules then asked agents that write code to work in a folder of their own, and asked for
a reviewer to be told the exact commit. This is one pull request, so it does not say how often such a review finds
something.

## Why we asked

One AI agent had written the code of a pull request that renames and merges tabs of our app (#4692), and its tests
passed. If such tests were enough, a second agent would only cost tokens. If they were not, we needed to know what a
reviewer has to be given.

## How we tested

We did not plan this as a trial. It is the record of one review. The reviewing agent was given the branch and worked
without the context of the agent that had written it.

On the same day two faults of our CI came up, and we record them here as well. No reviewer found those.

**Environment.** The machine and the model versions were not recorded.

## What we found

### The code was on the wrong branch

Two agent sessions shared one working folder. At 18:35 Korean time, the other session switched that folder to
`main`. The writing agent's commit (64946f7057) therefore landed on the local `main`, while the spec and the
decision record were on the feature branch.

The reviewer was told to review the feature branch. It found only documents there, and saw that the code stood on
`main`.

### A hidden tab kept a request for permission to itself

Our app, Ontology Atlas, holds a map of a codebase for people and AI agents. In a tab named Unverified, an agent can
check the map's open questions against the code, and a running check goes on when the person moves to another tab.

| Step | What happened |
|---|---|
| Before | A check is running, and the person has switched to another tab |
| The agent asks for permission | No notice appeared, because the hidden tab still counted as the one on screen |
| What should have happened | The app shows the request where the person is |

In the same way, finished work was marked as seen although nobody had seen it. The code itself shows the cause: it
asked whether the agent was open, and never whether the tab was hidden.

### Three smaller faults

The reviewer also found that switching tabs lost the keyboard focus, that an unknown count was shown as "· 0", and
that a hidden tab kept reading the folder again.

### Two faults in CI on the same day

Our CI plans which checks a change needs. Some checks needed a helper program to be built first, and a list kept by
hand said which. After a change on 18 December, the check of our instructions for agents needed the program too, and
nobody added it to the list. Runs of all checks hid the gap, because they also hold checks that stood on the list,
and so they built the program in any case. It came out with the first pull request that ran a narrow plan (#4691).

The other fault held up the tab change itself. After `main` had moved, the run that should have merged it timed out
in all three parts of the unit tests. A later commit on the same pull request names the cause: a search pattern in
the CI planner never finished when one file name in its list was in quotes.

## What we changed

The commit was merged into the feature branch, and no history was rewritten. We reset the local `main` after making
sure that it held no uncommitted work. From then on, an agent that writes code was to have its own working folder
and to look up the current branch before each commit. A reviewer was to get the branch and the hash of its last
commit.

With the fix (72a0001fd1), a hidden tab did not count as the one on screen any more. A test held this, and it failed
when the fix was taken out.

In CI, the plan then worked out the need for the helper program from what a check runs (ce49703f15). We tried the
new rule on 5 cases. Since e3f07fc119, five days later, one job prepares the program for every run that has checks
to do. The pattern that never finished was replaced by a test of each file name alone (425583536d).

## What this does not show

All that the reviewer found, two serious faults and three smaller ones, comes from one pull request. That is no
rate: we cannot say how often a reviewer with a fresh context finds what the writer's tests miss.

We also did not compare reviewers. Nobody else looked at the same change, and no reviewer with the writing agent's
context did.

## Sources

- The reviewer's report and the record of the main session of 19 December 2026, as the main session summarized them
  for this post. They are not public.
- Commit 64946f7057: the change that landed on the local `main`. The spec `2026-12-19-agent-one-team` tells how the
  reviewer noticed it.
- [#4692](https://github.com/wlsdks/ontology-atlas/pull/4692): the change to the tabs, the fix of the hidden tab
  (72a0001fd1) with its test, and the cause of the timeout (425583536d).
- [#4691](https://github.com/wlsdks/ontology-atlas/pull/4691): the first narrow plan, and the fix of the list
  (ce49703f15).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-19, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that the cause of the timeout in CI was still unknown. Commit 425583536d on #4692, made before that version was committed, names it and fixes it.
