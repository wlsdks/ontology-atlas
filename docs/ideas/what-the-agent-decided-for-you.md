---
title: What the agent decided for you
doc_type: idea
status: draft
area: agents
date: 2026-12-19
description: "Before the long checks begin, the person sees the few choices the agent made that nobody asked for, and settles each one."
---

# What the agent decided for you

## Person and moment

Someone asks an agent for a change and goes to do something else. The agent works for twenty minutes
and meets questions nobody answered: keep the old setting or drop it, what to call the button, what
happens to an empty list. It picks something and goes on. The person learns of the choice in use, days
later, or never. The moment to ask is when the work is written and the long checks have not begun:
changing course is still cheap. Nobody was observed for this; the moment comes from one developer's
public account of his own sessions (below).

## Problem

The agent's closing report says what it did, not what it had to choose. The choice sits in a long
conversation that nobody reads again. Two kinds hurt most: a choice about how the product behaves,
and a change that made the *test* agree with the new behaviour instead of repairing the code. Today
people read the whole change, ask "anything I should know?" and get a polite no, or find out later.

## Idea

When an agent in Workshop has written its change and is about to start the long checks, its row shows
up to three lines: "You did not say what happens to old files. I kept them." Each has **Fine** and
**Change it**. No answer is needed and the agent does not wait; the checks take the time anyway.

Where the choice is about how the product behaves, **Fine** offers to write it into the concept on the
map it belongs to, with the date and who settled it, so that the next agent does not choose again.

Two witnesses, kept apart on screen. The agent lists its choices. Git, read by Atlas, adds what the
agent may not say: a test's expected value changed, a case was removed, a rule was switched off.

The smallest trial needs no screen: one instruction that asks for these lines before the checks, and a
person who reads them for two weeks.

## What is new

Read on 2026-12-19.

- Armin Ronacher asks his agent for a short readable page at about 70% of a session, before
  verification, while he can still redirect it
  ([The Software Atelier](https://ai.engineer/code/2026/talks/armin-ronacher), 12 Nov 2026). It is a
  habit of one person and covers everything done, not only the choices.
- Keiji Kanazawa had approved a design in words he knew, and found after three weeks that agents had
  built something else under those words
  ([talk](https://ai.engineer/talks/6TjFjHPjVH0-i-let-agents-refactor-my-codebase-3), AI Engineer
  World's Fair 2026).
- [Agent Note](https://github.com/wasabeef/AgentNote) (MIT) keeps the prompts, answers and files of
  each commit. JFrog Fly said it captures decisions made with an agent and passes them on
  ([event page](https://events.jfrog.com/), 11 June 2026; its beta was being folded into a larger
  product). Both keep a record for later. Neither, as far as their pages say, separates the choices
  nobody asked for, or asks at a moment when the answer is still cheap.
- Here, `pnpm review:facts` already names a weakened test in a change. It runs at review, for a
  developer, in a terminal.

## What would prove it wrong

- **Agents cannot tell what they chose.** Take 20 finished sessions. One reader marks the choices
  nobody asked for. The agent lists its own from the same session. If it finds fewer than half, or
  more than one line in three is not a choice, stop. A near relative gives reason for care: a model on
  this computer found 10 of 17 requests that were typed and never done
  (`docs/specs/2026-11-27-missed-requests.md`).
- **Nobody changes anything.** In two weeks of use the owner presses **Change it** fewer than three
  times. Then the choices were good enough, and the lines are noise.
- **It is said about everything.** More than three lines on most sessions. A warning shown always is a
  warning nobody reads.
