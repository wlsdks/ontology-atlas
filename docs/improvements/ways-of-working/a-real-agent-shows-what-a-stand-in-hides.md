---
title: "We try the real agent before we build for it"
doc_type: improvement
status: current
area: agents
date: 2026-12-24
result: "not measured in time; 22 prompts and an evening of reading showed three faults that no test of ours could see"
---

# We try the real agent before we build for it

## The problem

Our tests talk to a stand-in, a small program that plays the agent. It does what we thought an agent does.
So the tests could only confirm what we already believed.

## What we did

Before building the part that runs a turn, we did two things in one evening.

**We asked the real agent.** 22 prompts to `claude-agent-acp` 0.119.2, in repositories made to be thrown
away. We stopped it, broke its lines and ended it at bad moments. 21 recordings are now part of our tests.

**We read what other open projects had already paid for**
([the research](../../research/2026-12-24-open-projects-for-the-unbuilt-agent-parts.md)).

## What it saved

Three faults of Atlas, none of which a test had shown:

- The agent can take its own question back. Atlas left it on the screen and recorded an Allow that reached
  nobody.
- A write allowed just before a stop is reported as failed, though the file is there. Atlas repeated that.
- **A conversation loaded again can come back in a mode that never asks.** This came from the reading. The
  makers of that program report it; we have not seen it ourselves.

## What we compared it with

Building first and trying later. And copying: one project's code repairs a case in which a group of programs
is not ended. We tried seven groups on macOS 27.2, and the fault did not occur, so **nothing was copied**.
Reading says where to look, and only a trial says whether it is so here.

## What it can miss, and when to go back

The first two faults are repaired. For the third, Atlas sets a mode that asks and waits for the agent's
answer before it sends anything. A review found that an agent could leave that mode again while its turn went
on. Atlas now stops such a turn, after five seconds of silence at most, and says that files may have been
written. This was tested with stand-ins only.

Codex was not signed in on that computer. It was tried a day later, and
[what it showed](../architecture/an-agent-program-is-one-file-of-recorded-facts.md) stands in its own file. Each case ran once, with one model on one Mac.

Do it again when the agent's version changes: a recording shows only the version it came from.

## Where the idea came from

The plan asked for a trial with real agents before this part.

## Commits or pull requests

`d1c91a0b44`, `4df899029c`, `d6a362aa93`, `64687ec857`, `e9ae58f983`, `50be4bf8df`, not on `main` when this was written. The cases and what
they showed: `docs/architecture/turn-engine.md`; the full report of the trial is not in the repository.
