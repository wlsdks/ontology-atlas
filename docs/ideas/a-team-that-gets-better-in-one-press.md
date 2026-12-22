---
title: A team of agents that gets better in one press
doc_type: idea
status: draft
area: harness
date: 2026-12-22
description: "Press once in Harness: Atlas builds a team of subagents for this repository, tunes it against the repository's own past, shows whether it really got better, and keeps every version to go back to."
---

# A team of agents that gets better in one press

**For later.** The owner asked for this page on 2026-12-22 and said it is a thought for later.
Nothing here is decided. On 2026-12-19 the owner agreed not to build a one-press team yet; the last
section says what would reopen it.

## Person and moment

A developer who hands changes to Claude Code (decision `1c8b10e1`). They have read that a team of
subagents works better, copied a few agent files from the internet, and cannot tell whether those
files help. They will not write a test for them, and they are not going to read research. No episode
found: only the owner has asked so far.

## Problem

- Agent files are written once and never measured. We ran our own for weeks on briefs that a blind
  comparison then beat on most of the roles tried.
- A better-sounding file is not a better agent. Telling a model that it is an expert does not make it
  more accurate, and longer instructions cost more, usually without a better result.
- When a change makes a team worse, nobody notices, and there is no way back.

## Idea

1. **One press.** "Build a team for this repository." Atlas says first what it reads, what it will
   cost and where the files go, and the person can stop it at any time.
2. **The repository is the benchmark.** Atlas finds moments in Git whose outcome is known: a fault
   reported once and repaired in five places, a review that let something through, a spec undone the
   next day. Each becomes a task with its answer hidden. The person writes nothing.
3. **It tunes while the person works.** The team tries a task, a judge that does not know which version
   is which scores it, one line of one brief changes, and it tries again. Only a change that wins on
   tasks not used to find it is kept.
4. **First each member, then how they fit.** The second score is teamwork: was anything lost on the
   way, was the same thing read twice, and is the team's result better than its best member's.
5. **Versions.** Each kept change is a version with its date, its scores, its cost and the one line that
   says what it does better. The person picks any earlier one in one press.
6. **The feeling of growing stronger comes from cases, not from a number.** "Version 4 finds the other
   four places with the same fault; version 3 found only the one you named", with both answers open side
   by side.

## What is new

Lists of agent files exist, and so do benchmarks. We have not looked for a product that makes the
benchmark from the person's own history and keeps the team honest with it; that search comes first.

## What we already know, from doing it by hand

On 2026-12-22 we did this for our own team. One repository, few runs, so these are leads.

- A repair agent whose brief says to look for the same fault elsewhere named all four other places in
  both runs; the old brief named none in both. The task was new to it.
- A planner's new brief scored 10 and 10 of 15 on a task it had not seen; the old one scored 6 and 7.
- Some changes did not help: a repository auditor stayed as timid as before.
- Two judges gave the same document scores one or two points apart. A small gain cannot be shown with
  two runs, and a score that rises every time would be a lie.
- It is not cheap. The first 78 runs came to about 219 dollars at list price, judges and research not
  counted. For most people that is the end of the idea unless a small model, fewer tasks and a fixed
  spending limit do most of it.

## What stands in the way

- **Atlas writes no instruction file today**, and "Never" in `.claude/rules/surface-exceptions.md`
  names a new one. This needs a decision record, a preview of each file, and Keep.
- **It spends the person's own allowance** while they are not looking. A limit they set, a running count
  and a stop come before the first run.
- **Past code runs again.** Each task needs a separate copy of the repository that cannot push, reach
  the network or touch the person's work.
- **Young repositories have no past.** With too few cases Atlas says so and builds nothing.
- **Agents differ.** Subagents, resuming and messages are not the same in each program. The first
  version would support one.

## A first step that is small enough

No team and no tuning. "Is this agent file any good?": pick one agent file the person already has, run it
and no file at all on five of the repository's own past cases, and show both answers side by side. If
people do not find that worth waiting for, the rest is not worth building.

## What would prove it wrong

- On three repositories that are not ours, a tuned team does not beat Claude Code with no agent files, at
  equal cost, on cases kept aside. Then the product is the test, not the team, or nothing.
- Git history gives fewer than ten usable cases in most repositories we try.
- People shown two versions' answers without names cannot tell which is newer more often than chance.

## What would reopen it

Our own team beats its best member on tasks it has not seen, twice; the measuring runs without a person;
and one person besides the owner asks for it.
