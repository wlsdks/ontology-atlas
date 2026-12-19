---
title: Rules and checks that still earn their place
doc_type: idea
status: draft
area: harness
date: 2026-12-19
description: "Harness shows what each instruction and each check costs and when it last changed anything, so a person can take one out without fear."
---

# Rules and checks that still earn their place

## Person and moment

A developer's agent gets an instruction file that only grows. Every mistake adds a line, every new
check adds seconds, and nothing is ever taken out, because nobody can say what would break. The moment
is the day a new model arrives, or the day a push takes four minutes, and they ask: which of these do
I still need? Not observed beyond this repository.

## Problem

Adding feels safe and removing feels risky, so the pile grows. It costs tokens at the start of every
session and minutes at every push. On this repository, between 2026-12-15 and 19, 106 pushes were
recorded. The lint step passed all 93 times it ran and took 549 seconds together. The Rust step passed
56 times out of 56. That does not say they are useless: a check that nobody trips may be the reason
nobody trips. It says that the count alone cannot answer.

## Idea

Two small additions, no new screen.

- **Checks.** Harness › Checks already shows how long each step takes. Add when it last said no. For a
  step that has not in a long time, offer one request: "put back three mistakes this check once
  caught, and see whether it, or a cheaper step before it, catches them". If a cheaper step catches
  all three, this one can go.
- **Instructions.** Harness › Context already shows what each file costs. For one rule at a time,
  offer a request that runs a few of the person's own past tasks with the rule and without it, and
  counts one thing: was the *rule followed*? Never whether the work was better, for the reason below.

Nothing is removed by Atlas. The person gets a range and a suggestion, and merges or does not.

## What is new, and what changed our mind

Read on 2026-12-19. The first plan was to replay past tasks with and without a rule and to say which
gave better work. Two studies say that a person could not see the difference:

- 17 real tasks, 288 runs, two agents: no measurable effect of instruction files on whether the work
  was right, with 10 to 15 points as the smallest effect it could have seen
  ([Khatri, July 2026](https://arxiv.org/abs/2607.27250), CC BY 4.0; abstract).
- Instruction files generally do not raise success and add over 20% to the cost, yet agents do follow
  them, and they help for habits that are unusual
  ([Gloaguen et al., Feb 2026](https://arxiv.org/abs/2602.11988); abstract).

So replaying answers only "is it followed", and a handful of runs is enough only for a large
difference. Philipp Schmid separates instructions that fill a gap in the model, which a better model
may close, from those that state a preference, which never expire
([talk](https://ai.engineer/talks/0vphxNt4wyk-dont-ship-skills-without-evals), AI Engineer World's Fair
2026). Only the first kind is worth this test. A simpler sign of age needs no model: a rule that names
a file or command that is gone. A checker for old documentation found such names in 23% of 356
repositories ([Treude and Baltes, June 2026](https://arxiv.org/abs/2606.09090), CC BY 4.0; abstract).

## What would prove it wrong

- **Checks.** Plant three old mistakes for each of our five quietest steps. If every step catches
  something nothing earlier does, all earn their place and there is nothing to show.
- **Instructions.** Ten past tasks, three runs each, with and without one rule. If the two ranges
  overlap for rules the owner is sure about, a person cannot learn anything from it, and only the
  checks half stays.
- **Nobody takes anything out.** After a month of showing it, no rule and no step was removed.
