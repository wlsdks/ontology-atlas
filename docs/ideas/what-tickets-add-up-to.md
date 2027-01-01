---
title: What tickets add up to
doc_type: idea
status: draft
area: agents
date: 2026-12-29
description: "Once agents write a ticket for each piece of work, Atlas can show which parts keep outgrowing their plan, turn what is always left into one rule, and tell a week's work without anybody writing a report."
---

# What tickets add up to

## Person and moment

Someone who hands most of their work to agents, several a day, in one repository. On Friday they are asked
what was done and why, or they wonder why one part of the product always takes longer than they thought.
Nobody was observed for this. The need comes from the owner, who called the ticket an *agentic history*.

## Problem

A chat ends and is not read again. Git keeps what changed and the commit's own words, but not what was
promised before, what was found on the way, what was left, or which agent it was. A ticket has all of
these and Atlas checks part of them against Git, so the records can be counted without asking anybody.

## Idea

Each use needs nothing that is not already in a ticket. The first is the one to try.

1. **Where plans do not hold.** For each part of the map: in how many tickets the scope grew or files
   changed outside of it. A part that is outgrown in most of its tickets has a boundary that is wrong on
   the map or in the code. The press offers the reasons the agents wrote and a ticket to look at it.
2. **What is always left becomes one rule.** *Left again and again* does this for lines under one name.
   The next step is to see after a month whether the rule ended it.
3. **A week told by part of the product.** From merged tickets: what was done, decided and left, in the
   words agents wrote for the person, with the commits behind it. Nobody writes it.
4. **What a part went through.** The Wiki shows what tickets decided, found and left for a part. With the
   history it can also say which agent worked there, when, and on which branch.
5. **Which agent for which work.** For each agent: how often its conditions were met *and said how*, and
   how often its scope held. Only for the same kind of work, and only over many tickets: an agent that gets
   the hard work looks worse.

The Relations tab draws [which finished work was changed again](../specs/2027-01-02-tickets-in-time.md) since 2027-01-02;
that spec also counts how useful tickets were in their first five days.

Not worth trying again: handing the next agent what earlier ones left in the same place. It helped in 0 of
20 cases ([the spec's first trial](../specs/2026-12-28-tickets-agents-write.md)).

## What is new

Issue trackers count what people type into them. Here an agent writes the plan before it works and Git
says afterwards whether it held, so the two can be compared without anybody keeping a form up to date. No
search of other tools was made for this page.

## What would prove it wrong

After 50 merged tickets in one repository, list the five parts whose scope grew most often and ask the
person which of them they already knew to be badly cut. If they call the list random, or knew all five, the
first use is not worth a screen. If more than a third of the tickets name so wide a scope that nothing can
lie outside of it, none of the counts means anything, and the scope has to be asked for better first.
