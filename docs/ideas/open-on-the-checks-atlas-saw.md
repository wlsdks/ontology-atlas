---
title: Open on the checks Atlas saw
doc_type: idea
status: draft
area: product
date: 2027-01-02
description: "The README and the gateway would open on whether the tests an agent speaks of ran after its last edit, and put its own report second."
---

# Open on the checks Atlas saw

## Person and moment

A developer hands tasks to Claude Code in a repository with its own tests. The task has just stopped,
the last message says that all tests pass, and they are about to commit. Nobody was observed for this.

## Problem

The sentence may be out of date: a test failed, or a file changed after the last run. Today the person
scrolls the terminal or runs the tests again. Our public pages open on what the agent says it left out,
which is the agent's word. Any tool can ask an agent for that.

## Idea

Since 2.25.0 a task's page shows the tests Atlas saw run, a failure, and a file that changed since,
above the agent's report. The README and the gateway would open there, with the report second.

> "All tests pass," says your agent. Did they run after its last edit?
>
> Hand a task to Claude Code in Atlas. When it stops, you see which tests Atlas saw it run, and whether
> they passed after the last edit. If one failed, or a file changed since, that stands above the agent's
> own report of what it left out.
>
> Atlas does not run the tests itself. It does not see checks inside a script.

The words come with a picture or not at all. The README's picture shows no such card today, and the
gateway's first window is an empty task box. The picture has to show a mismatch: the tests pass, a file
is edited again, and the agent still says that all pass.

It holds for tasks started in Work with Claude Code, on macOS and Linux, and for test programs that
Atlas knows by their command. It would amend
`docs/records/decisions/2026-12-27-introduced-by-the-report-167a9895-9af7-48ad-915c-8e2391d5f372.md`,
whose count of downloads runs until about 2027-01-10.

## What is new

Other apps also start several agents and show their changes, and a pull request's checks also say
whether tests pass. This speaks earlier, before the commit, of what was seen in that one conversation.
We do not claim that nobody else does it.

## What would prove it wrong

The belief is that the card often has something to say. Replay public Claude Code conversations through
the same rule: of at least 50 last messages that say tests pass, 15 % or more must end failed or out of
date, and in at least half of 20 read by hand the tests must be able to reach the changed code. Below
either, the present opening stays and the card comes second. The one fitting set found so far asks for
an account and consent to its terms, so this has not been run. In 400 public runs of another agent, 108 of
312 such messages (~35 %) ended failed or out of date
(`docs/experiments/2027-01-02-how-often-tests-pass-lacks-a-clean-check.md`), which does not settle it: that
agent is not Claude Code and has its own habits, and nobody read whether its tests could reach the changed code.

Later, of the first ten people who finish five tasks, at least three should name a time this line
changed what they did next.
