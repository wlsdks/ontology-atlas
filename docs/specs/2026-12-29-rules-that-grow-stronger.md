---
title: "Rules that grow stronger: the bar this work is held to"
doc_type: spec
status: draft
area: product
date: 2026-12-29
decisions: []
---

# Rules that grow stronger: the bar this work is held to

This page was written before the structure was settled. The structure, its trial and its first version are each held against it.
The structure itself is added here once it passes the design gate.

## What the owner asked for

Said on 2026-12-28 and 2026-12-29, translated:

- A plain wiki will not be used, and nobody will type into it. It should pile up while people work with agents.
- It must feel very comfortable, and the feature itself has to deserve that. Only the essentials keep piling up.
- An empty project, and one with thousands to tens of thousands of documents, each get the best by itself.
- Tickets, Git and the other features join by themselves. The inner structure and its wiring come first.
- Piling up garbage has little meaning. The structure must grow stronger as it piles up, and cut an engineer's work away.
- The design stands on the unmerged integration branch, not on `main`.

## The job it removes

**Repairing the same kind of fault again, somewhere else.** From 28 November to 19 December a kind came back 59 times, more than a day
after its last repair, in 21 kinds (by one agent's labels, `docs/ontology/repeated-fixes/`). Repairs within a day of each other are left
out, for they may be one sweep by the same hand. General checks help little so far: three built for a kind stopped 5 of 28 past defects,
and 0 of 9 kept aside ([Fixed later](2026-12-19-fixed-later.md)). A crossed decision was found three times. Only this repository was counted.

If the design does not remove this job, it fails, whatever else it does well.

## The bar

Every line can fail. A number marked *chosen* is the lead's choice and not a measurement.

### For the person

| | Must be true | How it is checked |
|---|---|---|
| P1 | The person gets no new chore: nothing to type, sort, tag or approve | Walk one rule's whole life and count the presses it needs: 0 |
| P2 | It is quiet | In a replay of 100 past changes, at most 5 would stop the person, and at least half of what the agent is told is right (*chosen*) |
| P3 | It grows stronger | Replay the repairs by date at a third, two thirds and all of them: the next repair is placed better each time, read as the distance from the same replay with shuffled kinds, which rises by itself as cases pile up, while the rules an agent reads for one change stay at 10 or fewer (*chosen*) |
| P4 | It keeps garbage out | A rule begins only from words a person settled or from the second repair of a kind. One repair, a summary or an agent's guess makes none |
| P5 | It never claims more than it knows | Only a person's proven words bind. No text says that nothing was crossed. A false alarm is kept and narrows the rule |
| P6 | Empty and large projects take one path | Empty: no setup, no empty page, no question. Large: nothing is imported and no model reads the whole folder. With 10,000 rules the first lookup takes at most 500 ms and later ones 50 ms (*chosen*) |

### For the structure

| | Must be true | How it is checked |
|---|---|---|
| S1 | Each fact has one true home, in a file or in Git | Delete everything derived: the answers are the same |
| S2 | A pointer survives, or says that it is dead | One row for each kind of pointer against rename, merge, delete and clone |
| S3 | Another worktree sees a rule before any commit. A second computer gets a kind of fault through Git. A person's words stay on this computer in the first version | Both paths are described step by step, with what a pushed branch and a public repository show |
| S4 | One module answers "which rules stand near this work?" | No feature builds a join of its own. A new feature adds one call, and one origin if it also writes |
| S5 | There is no fourth home for "why" | The design names what it extends and what it retires among decision records, wiki pages, a concept's decisions and the repeated-fixes pages |
| S6 | Two processes and several worktrees can write at once | Lock, order, stale read and a crash between two writes are each answered |

### For the wiring

| | Must be true | How it is checked |
|---|---|---|
| W1 | Each join names a real place in the code | `file:line` on the integration branch at the recorded commit. A joint that does not exist is called missing, never drawn as present |
| W2 | It obeys `docs/architecture/layers.md` | The direction of every new dependency is shown, and no service crate depends on another |
| W3 | Nothing else waits for it | When it is absent, slow or fails, Tickets, Git, Review and the map work as they do today |
| W4 | It comes off cleanly | The files that change on removal are listed, and hold only its own wires |
| W5 | Agents can use it while the app is closed | The path through the MCP server is shown without the app |

## The gates, in order

1. **Design.** S1 to S6, W1 to W5, P1, P4 and P5 are judged on paper. An open point is written with both sides, not smoothed over.
2. **Trial, before any product code.** For each kind, an agent with no knowledge of later repairs stands at the kind's second repair and names
   at most ten files where the fault still is or will come back. It does so once with the kind's record and once without.
   - The record is written for the trial from the first two repairs alone, its title included, by an agent that has seen no later commit.
     Today's pages were written after nearly all the repairs and would give the answer away.
   - Both runs are given the diffs of the first two repairs. Only the record differs, so it cannot win merely by saying where to look.
   - Only a file counts that neither of the first two repairs touched, that stood there already, and that a repair more than a day later
     changed. 18 kinds can score.
   - Pass: with the record at least 9 kinds are hit, at least 3 more than without it, and at least 3 more than by the best script, which
     names the files most often changed together with those of the first two repairs and hits 6 (*chosen*; the script is measured).
   - Fail: nothing is built, and the result is published all the same. P2 and P3 are measured in the same replay.
   - The run may use at most 40 dollars of the owner's allowance.
3. **First version.** Work starts after pull request #5478 is on `main` and the wiring has been compared with it again. It is one slice that
   removes the job above, tried in the app on an empty folder, on this repository and on a permissively licensed one it was not designed on.

## Rules of the work

- The design reads the integration branch at `78e9dee4dc`. When the branch moves, only what the difference touches is checked again.
- This page is changed before a result is seen, never after it, and each change stands under Revisions with its reason.
- Each claim is marked as measured, read or believed. A measured one names its script or command.
- The planner and the engineer hand in; the lead scores each line as pass, fail or open, and records it below.
- Every trial gets one post in `docs/experiments/`, failed ones too.

## Score

| Gate | Date | Result |
|---|---|---|
| Design | not yet | |
| Trial | not yet | |
| First version | not yet | |

## Revisions

- 2026-12-29: first draft, before the structure was settled and before any trial.
- 2026-12-29: still before any trial. The engineer showed that a script without a model passed the first mark (10 of 23 kinds by naming the
  files of the first two repairs), that today's pages would leak the answer, and that the figure on tests said nothing, since 256 of 262
  comparable changes touch a test. The lead reran all three, and found that 101 of 206 repeats came within a day, so the job is stated with
  59 comebacks and not 124. S3 no longer asks that a person's words reach a second computer without a press and also never leave unseen.
- 2026-12-29: still before any trial. The engineer found a stronger script, 6 of 18 kinds, so the mark rises from 8 to 9, and both runs now
  see the same diffs. P3 is read against shuffled kinds. The owner asked to go on to the merge if the bar is met and not to work long; the
  lead takes that as leave for the trial within the 40 dollars named before.
