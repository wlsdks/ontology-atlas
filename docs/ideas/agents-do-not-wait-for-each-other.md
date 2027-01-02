---
title: Agents do not wait for each other
doc_type: idea
status: draft
area: harness
date: 2027-01-02
description: "Atlas could give the agents it starts one turn to compile, held only while they compile, and check finished works once together. What was measured here, and what has to be tested first."
---

# Agents do not wait for each other

**In one minute.** A person gives work to several agents, and the work takes hours although the computer
is nearly idle: one agent's tests wait for a clock or for Git, and the others wait for that agent. We
found this in our own repository, removed most of it with scripts, and ask what of it Atlas can give to
everybody.

**Recommended order:**

1. Say it right. Our Harness proposal "Take turns on heavy commands" told people to put a lock around a
   heavy command. A lock around the whole command is what made our agents wait. It now says to hold the
   lock only while the command builds. Done with this change.
2. Test next: agents that Atlas starts get the turn by themselves, without a script in the repository.
3. Later: finished works are joined and checked once.

**The strongest argument against it:** only languages that compile have this problem. In a repository of
TypeScript or Python there is little to take turns on, and a person with one agent never waits.

**Words.** *To compile* is to turn source into a program; it uses every core it is given. *The turn* is
the right to compile; one agent has it at a time. *A work* is a task that an agent does in its own copy
of the repository.

## Person and moment

A developer with four agents on one Mac comes back after an hour. Two agents say "waiting for the build".
The fans are quiet. They cannot see who waits for whom, or that the one in front only waits for a clock.

Observed on one computer, the owner's, on 2027-01-02. Nobody else has been watched.

## What we found in our own repository

| Cause | Measured | What our scripts do now |
|---|---|---|
| The turn lasted as long as the whole command, tests included | Of the time it was held, 29% was compiling; the rest used 0.5 to 3.3 of 18 cores | The turn ends with the build, and tests run beside the next build while there is room |
| Who came first did not go first | A step was overtaken by one that came minutes later | A line |
| An agent was asked to check the other agents' changes too | 35 packages tested, 2 of them its own | It compares with the branch the works are joined in |
| A run stopped at the first failure | 58 of 99 runs, with a median of 16 checks not run | One run lists every failure |

The figures of the turns are in
[Only the build takes a turn](../improvements/checks/only-the-build-takes-a-turn.md).

## What Atlas could do in any repository

**The turn, for agents that Atlas starts.** Atlas gives their terminal a `cargo` that takes the turn while
it compiles and then gets out of the way. Nothing in the repository changes, and Work says "waits for
*checkout page* to compile". The turn is a file lock that the system returns when a program ends, so a
crash holds nobody up.

- It changes the surroundings of a person's agent. So it is a switch that is off at first, it says what it
  does, and it needs a decision record before it is built.
- A terminal the person opened by themselves is left alone.
- A build that fails must fail exactly as it does without us. This is where such a tool loses trust.

**Joining and one check.** Each finished work has had its own light checks. Atlas joins them in a folder
of its own and runs the repository's whole check once. If it fails, it tries half of the works, and half
again, and says whose work it was. With four works that is one whole run where there were four, and three
runs in the worst case of one culprit. Atlas would have to know the repository's whole check. It can read
it from the files that describe the checks, or ask once.

**How this differs from two earlier answers.**

- [Atlas shares the computer between agents](share-the-computer.md) said no to a switch that *holds
  commands back*, since turns promised at most about 4%. This one is for people who take turns already,
  as we did, and *lets commands go* earlier. Where nobody takes turns, that earlier "no" still stands, and
  the first test below decides.
- [Many agents at once](many-agents-at-once.md) said no to Atlas putting merges in order. Joining here
  happens in a folder that is thrown away: nothing is merged into anybody's branch.

**What Atlas must not do.** It must not skip a test or say that one is not needed
([Each agent runs only the tests that matter](only-the-tests-that-matter.md)). Every gain above comes
from waiting less, not from testing less.

## What to test first

1. **Does it pay outside our repository?** Take two open repositories in Rust with a permissive licence,
   start three works in each, and compare the time until all are done, with and without the turn. Stop if
   the gain is under a fifth.
2. **Does anybody have it?** Of the people who run two or more agents at once, how many work in a language
   that compiles? Unknown. Atlas collects nothing, so this has to be asked.
3. **Is joining safe?** Join the last twenty groups of works of our own repository again and count how
   often the joined check fails although each part had passed.
