---
title: "An automatic Allow is spent once, under the terms it was judged by"
doc_type: improvement
status: historical
area: agents
date: 2026-12-25
result: "not measured in time; a switch to asking between the verdict and the answer lets nothing through"
---

# An automatic Allow is spent once, under the terms it was judged by

**No longer in use, but for the proof itself.** On 2026-12-26 the conversation that compared and spent it was deleted
([migration.md](../../architecture/migration.md), S16). `turn-judge` still makes the proof.

## The problem

[One rule](one-rule-says-which-writes-wait.md) says which requests of an agent go without a card. Between its
verdict and the answer to the agent, a person can switch on "Ask before every write" or press Stop.

## What we did

An Allow is now a proof, an object no other part can make. It holds its question and the terms of the turn:
where it may write, and whether every write asks.

- **It is compared again** with the question and the turn, just before the answer is written. If the terms
  changed, the question is judged once more, and then it is the person's.
- **It is spent once.** One proof starts one answer.
- **It leaves a line.** The act log says by which rule something was allowed, and never which file.
- **Terms only narrow.** Switching asking on counts at once. Switching it off counts from the next turn.

The rule is in `src-tauri/crates/turn-judge`, the comparison in `turn-engine/src/actor`.

## What it saved

Not measured. Automatic Allows get a limited share of the log: about 1,500 would have pushed out every
cleanup a person made.

## What we compared it with

- **A number for each version of the terms.** Two copies could carry the same number, so the proof holds the
  terms themselves.
- **The rule before it:** a review put 6 million random requests to both, and none that had asked went.

## What it can miss, and when to go back

The first version let a running turn gain a place to write. A review found this before the app used it. That
place is now fixed when the turn starts.

An answer the agent already has cannot be taken back. It is off by default, and a signed-in Claude was not
tried. Look again if the log shows an Allow after the switch to asking.

## Where the idea came from

Checking again at the moment of use is a common practice.

## Commits or pull requests

#5252 (`664c2e51d0`, and `28872d4394` for the number; the 6 million), #5255 (`f5b0de2d02`, `a16c4a15a3`), #5264
(`0167aa554a`: the log line and the 1,500). `docs/architecture/turn-engine.md`, section 2.3. Slice S16.
