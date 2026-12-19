---
title: Two defects only the independent reviewer caught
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

# Two defects only the independent reviewer caught

## Question

During the nav-names work (PR #4692), the implementer's own tests passed. What
did an independent code-reviewer, starting from a clean context, find that
the implementer did not?

## Why it mattered

If a writer's green tests were enough, a separate reviewer would be wasted
tokens. If they were not, the cheapest effective verifier needed a name and a
standard set of inputs.

## Method

This is an incident record, not a planned trial. The code-reviewer was given
the branch to review and worked without the implementer's context. The
defects below are the ones it found, followed by two CI incidents of the same
day.

## Results

**1. Wrong branch.** The implementer built in the shared checkout. At 18:35
another session switched that checkout to `main`, so the feature commit
(64946f7057) landed on local `main` while the spec and decision stayed on
`feat/nav-names-ade`. The code-reviewer, told "review branch X", found that X
held only the documents.

**2. Hidden tab.** The Unverified tab stays mounted while hidden. The turn
stage was computed as `useTurnStage(owner, agent.open)`, ignoring
`frame.hidden`. A running check's permission request therefore never reached
the notice seat, and finished turns were marked as seen. The writer's tests
passed.

The reviewer also found three smaller faults: keyboard focus was lost on a tab
switch, an unknown count was shown as "· 0", and what the review called hidden reads.

**CI planner gap.** A hand-kept list of the gates that need the site-data
program missed `agents:check` after a change on 12-18. The gap sat latent on
`main`, because full CI runs masked it; the first narrow plan (PR #4691)
exposed it.

**Train timeout.** The nav pull request's merge train timed out in all three
unit-test shards after `main` moved. At the time of writing this was still
under investigation.

## What we changed

- **Wrong branch.** The commit was merged into the feature branch, with no
  history rewritten. Local `main` was reset with `--keep` after confirming it
  held no uncommitted work. New rules: a writer works in its own worktree and
  checks `git branch --show-current` before each commit, and a reviewer gets
  the branch together with its head SHA.
- **Hidden tab.** The stage is now `useTurnStage(owner, agent.open &&
  !frame.hidden)`. A test proves it: the test fails when the fix is reverted.
- **CI planner.** The need for the site-data program is now derived from
  whether a gate runs the Node test runner or the vault validator, instead of
  a hand-kept list. The fix was gate-probed 5 ways.

## What it does not show

- Two defects in one pull request. This is an incident, not a rate: it does not
  say how often a clean-context reviewer finds what a writer's tests miss.
- It does not compare reviewers: no second reviewer, and no reviewer with the
  implementer's context, looked at the same change.
- The train timeout's cause was unknown when this was written; it is recorded
  as an open incident, not a finding.

## Sources

- The code-reviewer's report and the lead session's transcript of
  2026-12-19, summarized in the lead's facts for this post.
- Commit 64946f7057, the feature commit that landed on local `main`.
- [PR #4692](https://github.com/wlsdks/ontology-atlas/pull/4692): the
  nav-names change, the hidden-tab fix and its test.
- [PR #4691](https://github.com/wlsdks/ontology-atlas/pull/4691): the first
  narrow CI plan, which exposed the planner gap.
