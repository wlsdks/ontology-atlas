---
title: Look after CI, so that nobody waits for checks nobody needs
doc_type: idea
status: draft
area: harness
date: 2026-12-24
description: "Harness proposes the rule that lets GitHub stop unneeded runs by itself; Monitor shows what still waits and offers one press for a run that is certainly left over."
---

# Look after CI, so that nobody waits for checks nobody needs

It continues [Many agents at once](many-agents-at-once.md): state in Monitor, rules in Harness. A *run* is
one start of the checks on GitHub, made of *jobs* that each need a machine.

## Person and moment

Someone whose agents opened several pull requests. All are finished, none is merged, and GitHub shows a
long list of waiting runs. Observed: the owner, on 2026-12-24.

## Problem

GitHub runs [20 jobs at once on a free account, 5 of them on Macs](https://docs.github.com/en/actions/reference/limits).
That morning 29 runs with about 100 jobs waited, some of them needed by nobody.

**Counted here through the API, 21 to 24 December:** 44 runs went on after their pull request had been
closed without a merge, for 612 machine minutes. Some may still have been useful.

## Subtract first: GitHub can do most of it

- **A newer push replaces the older run.** This is GitHub's
  [concurrency setting](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency),
  a few lines in the workflow file. By default it drops only a waiting run; `cancel-in-progress` also
  stops a running one. Our main checks have it.
- **Closing a pull request stops nothing**, because [closing starts no run
  unless the file names it](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows).
  If `closed` is named and the jobs are skipped for it, that empty run should replace the old one. This is
  our reading; **we have not tried it**.

## Who does what

| What happened here | Who should do it |
|---|---|
| Runs of a closed pull request, or of an older push | **GitHub, by the rule.** For a closed pull request's run that the rule misses: **one press** |
| Nobody could see what waits | **Atlas shows it by itself**, while Monitor is open |
| Four finished pull requests, joined into one | **An agent that explains first** |
| 227 Mac jobs in three days never got a machine | **An agent proposes** moving them out of pull requests, as we did |
| Two runs waiting since July, though GitHub's limit for a run is 35 days | **One press** if their pull request is closed; else an agent, which also knows the [stronger cancel](https://docs.github.com/en/rest/actions/workflow-runs) |
| About 3,820 records are gone | **Only said**: "GitHub no longer has them", never zero. [GitHub changed how long it keeps runs](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository) on 1 October; whether that is why is not checked |

## What the person sees and presses

**In Harness, Hooks & CI:** "Checks go on after a pull request is closed." **Ask an agent to change it.**
It does so on a branch, and the person merges it.

**In Monitor:** "12 runs wait, 3 are running. The oldest has waited 14 min." On each piece of work: "Checks
wait", "Checks run", "Checks failed" or "Checks passed". No place in the queue and no time left: we found
neither in the API.

**The press:** "3 runs belong to a closed pull request. **Cancel 3 runs**". Each is named first. Atlas
asks GitHub again just before, and leaves out a run that changed. A run can be
[started again for 30 days](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs);
the page does not say so for a cancelled one, so we try that before promising it.

## Never without asking

- **Runs of others.** GitHub's name for who started a run cannot decide this: all 1,283 runs counted here
  carry one account, whichever session started them. Atlas offers a run only if its pull request is closed
  without a merge, the account is the person's, and no worktree with a session holds its branch.
- **Runs on the main branch, a release or a publication.** No button at all.
- **Starting or repeating runs.** In a private repository this can
  [cost money](https://docs.github.com/en/billing/concepts/product-billing/github-actions).
- **Merging, closing or joining pull requests.** No button.

## What Atlas may do, and what needs a decision

**Today:** read the workflow files, and ask GitHub on a press for descriptions of merged changes. The rule
needs no more.

**A new decision must allow three things, each by itself:**

1. *Asking again and again*, only while Monitor is open and after the person switched it on. GitHub allows
   5,000 questions an hour, shared with the person's agents. [An unchanged answer to a signed-in question is
   not counted](https://docs.github.com/en/rest/using-the-rest-api/best-practices-for-using-the-rest-api).
2. *Which sign-in.* Through GitHub's own program, `gh`, as the person signed in there. Atlas keeps
   no token and shows the account's name.
3. *Writing to GitHub*: cancelling, and nothing else. Each press is logged on this computer.

| The repository | What stands there |
|---|---|
| Is not on GitHub | No line about checks |
| Has no workflow | "No checks run on GitHub", once, in Harness |
| `gh` missing or signed out | The rule in Harness still works; Monitor says "Checks not read" |
| GitHub does not answer | The last state with its age |

## The smallest first slice

**The rule in Harness, and nothing else.** Atlas itself sends nothing. Before that, by hand: put the rule into this repository, close a test pull request, and see whether its runs stop.
Then count for three days. The figure to beat: **612 machine minutes**.

The lines in Monitor come second, the press last.

## What would prove it wrong

- The rule does not stop the runs of a closed pull request. Then the press comes first.
- After the rule fewer than one run a day is left over. Then **build no press**.
- Pull requests wait as long as before. Then too few machines are the cause, not leftover runs.
- Four of five other people with agents already have both rules, or never wait.
- One needed run is cancelled. Then Atlas only shows.
