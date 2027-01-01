---
title: "Relations as one picture: tickets in time, and whose code later work changed"
doc_type: spec
status: draft
area: agents
date: 2027-01-02
decisions: [3b6b7ce5]
---

# Relations as one picture: tickets in time, and whose code later work changed

**In one minute.** The Relations tab of Tickets becomes one picture. Time runs down with the newest at the
top, tickets that ran at once stand side by side, and a line leads from a later ticket into an earlier one
whose code lines it changed. It replaces a column of prose and a table that the owner refused on 2027-01-02.

## Are tickets useful? What the records say

The owner asked for an honest look before the redesign. Counted on 2027-01-02 in this repository's store
(33 tickets in five days, 31 of them merged when counted).

| Question | Found | Reading |
|---|---|---|
| Is the promise kept and proved? | 115 of 126 conditions were marked met, each with how it was seen | **useful now**: no other record says what was promised before the work |
| Do agents write them? | on 1 January the branch of 8 of 35 merged pull requests had a ticket; on 31 December 3 of 30. Work merged through an integration branch is not seen by this count, so it is a lower bound | **too few**: what has no ticket is missing in every picture |
| Does what was left get done? | 99 lines left by 31 tickets: 67 for an agent, 14 for a person, 13 for another computer, 5 unsaid. None was settled or taken up in the store, though at least six were done later by tickets that did not know of each other | **weakest part**: a list nobody comes back to |
| Did the old tab show a relation? | no part had the 8 merged tickets its picture asks for, and no ticket was linked with another | **it had nothing to show** |

*For an environment of agents*, the ticket is the one place that holds the intent before the work, and Git
says afterwards what became of it. That pair stays worth having however good agents get, and only grows with
their number. It is worth little as a list of states, which every tool has.

## What was chosen, and what the trials threw out

The question of the picture is **what ran together, and which finished work was changed again**. A person who
hands out 6 to 20 pieces of work a day sees neither in a list. Nobody was observed needing it; the need is
the owner's refusal and a planner's reading of the tickets.

| Relation tried | Result | Verdict |
|---|---|---|
| A later ticket touched the same files | a reader who did not know the rule called 10 of 25 such pairs follow-ups or repairs; the bar set before was 70%. Without T-2, whose range holds other tickets' work, 10 of 15, a cut made after seeing the result | not drawn |
| Rows for parts of the product | the 12 busiest folders held 33% of the marks, the bar was 50%; 26 of 55 places had no concept | dropped |
| **A later ticket replaced or removed lines the earlier one had added** | a fact of Git's line history, told as it is: "T-31 changed 84 of the 1,274 lines T-27 added" | **drawn** |

Shown from 10 lines and 1% of what the earlier ticket added; less is told on a press. A line is drawn only where
both tickets can be seen together: within 400 px and at most one column between them. A join further apart
ends in a short arrow with the numbers of the other tickets, at both ends; the first build drew those as lines,
and one large ticket that changed five old ones filled the window with parallel tubes. A follow-up changes
lines too, so the words never call it a fault, and nothing is scored or ranked.

## How the lines are counted

- **Whose commit.** One in the ranges of several tickets belongs to the ticket on whose own line of commits
  it lies, else to the narrowest range. Work that main took as one squashed commit is that commit.
- **Whose line.** Git's `diff` says which lines a step replaced, and its `blame` who had added them, at most
  90 days back. Moves of a whole file and white space count as nothing; tests, documents and translations
  do not count. A ticket that main took in one commit with another, or as the last of several rebased commits,
  has no lines told. Code moved into another file counts as removed, so a figure can be too high for a split.
- **Once.** What a step replaced never changes, so it is read once and kept in the app's cache, in numbers and
  commit ids, never a line of text. Only the tickets in view are asked about, the newest first.

## Acceptance criteria

1. Planted tickets that change k of n lines are told as k of n; a rename, white space, tests and a ticket's own
   later commits are not.
2. The tickets stand at once; lines follow as Git answers, and the List is no slower than before.
3. No line touches a ticket, and two tickets that ran at once never share a column.
4. Every old way in (an opened ticket, the map's lens, `?view=left-again`) still leads to the same thing.
5. The real tickets of this repository are opened, pressed, left and come back to in the built app.

## Out of scope, and next

- Warning two open tickets that change the same lines now: the most useful next step for many agents at once.
- *Since you last looked*: what changed in the picture since the person was here.
- Making agents take up what was left: handing it to them unasked helped in 0 of 20 cases before.

## Revisions

- 2027-01-02, after the first build ran with the day's own tickets: far joins as numbers; how long a ticket took
  stands on its stub, as height alone misled; "left for a person" in place of "for a person", since five of
  nine rows were no task.
- 2027-01-02: first version, after the planner's four rounds, two blind readings and two rounds of drawing.
