---
title: "What a ticket came from, and the same lines on the map"
doc_type: spec
status: draft
area: agents
date: 2026-12-31
decisions: [e24e4d77]
---

# What a ticket came from, and the same lines on the map

**In one minute.** Two smaller parts of [the relations tab](2026-12-31-where-work-leaves-its-scope.md), built with it. An opened ticket shows the
tickets it is linked with: which ticket's leftovers it took up, what took up its own, and how each of them stands. And the lines "often outside its
scope" can be laid over the map, where the person looks at the product anyway.

## Decision

**Build both, with the tab.** The owner chose all slices on 2026-12-31. The advice was to wait with them: few tickets have taken up another's line yet,
and the map already has one lens. So both take no room where they have nothing to say: a ticket without a link shows nothing new, and the map
changes only after a press.

## Person and moment

A developer who hands several changes a day to agents (decision `1c8b10e1`).

- *Slice 3*: they open a ticket and wonder where it came from, or whether what it left was ever done. Today a ticket shows one step each way: the lines
  it was made of (*T-460 wrote*) and, under a settled line, *became T-470*. Whether T-470 is done takes a press, and where T-460 came from another.
- *Slice 5*: they stand on the map before handing over a change. That work there often reaches another part is only in Tickets.
- **No episode found** for either. *Request*: the owner's words, in the first spec.

## Slice 3: the tickets one ticket is linked with

**What is a link**: only a left line that another ticket took up (`from` there, `## Settled` here). Atlas writes both in one step. No likeness, no
shared files, no words such as "see T-460" in a text.

- **Where**: *Plan and result* of the opened ticket, under *Left to do*, in the place of today's *T-460 wrote*, which it takes in. A ticket nobody took has it too.
- **What**: a list by number, which is also the order they were written in, since a ticket can only take up what stood before it. This ticket is marked. Each
  row before it says what it left that was taken up; each row after it says what it took up. Every row has its number, its title and its state with the list's own small mark.
- **Which**: what it was made of and what those were made of, and what took up its lines and what took up theirs. Others that took up lines of the same earlier ticket are not shown.
- **How much**: three before and three after; the rest behind one press at that end. The walk goes both ways as far as links lead, and stops at 40 tickets or
  200 ms, which it says.
- **A press** opens that ticket and adds a step to the history, so Back returns. It settles nothing: that stays with *Left to do*.
- A ticket made of what 14 others left shows the newest three of them and "11 more before".
- A ticket that was deleted keeps its number and says so; the line's words stand if the other side still has them.

**It needs no index and no concept's uid**: each step reads one ticket file, asked for only when the opened ticket has a link.

## Slice 5: the lines on the map

- **Opening it**: *View › Where tickets often leave their scope* in the map's title bar, *Show on the map* on a line in Tickets, the search for screens (where *Workarounds* stands too), and the address
  `?lens=outside&line=`. It is a lens as *Workarounds* is: Flat only, one lens at a time, `Esc` leaves it. No key of its own and no chip in the bar.
- **What is drawn**: up to five lines, and the weaker one it was opened for from Tickets, from A's disc to B's, with an arrow at B and the number from the list. Everything else dims as under the
  other lens.
- **B is a folder without a concept**: this is the likely case (21 of 28 lines in this repository). The map draws only what the folder of concepts has, so there is
  no made-up disc. A short broken stub leaves A with the number, clear of A's name, at one of a few fixed angles, since its direction says nothing, and the list names the folder and says "not on the map".
- **A or B is not in sight** (folded into its parent, or another realm): the line ends at the parent that is drawn. If both end in one disc, a number stands on it and the list says so.
- **The list** stands in the concept list's seat, as the other lens's does: the same five lines in the same words, and under the chosen one "188 of 377 tickets for Orders also changed Webhooks" with
  **See the tickets**, which opens the line in Tickets. Writing a ticket stays there: one place for one act.
- **Reading**: the same answer as the tab's, from the same index. The map asks nothing before the lens is opened.

## States

| State | What the person sees | Next |
|---|---|---|
| Ticket with no link | nothing, no heading | nothing |
| Link to a ticket that cannot be read | its number, "cannot be read" | press: the page for that file |
| The line goes on past 40 | "It goes on; these are the nearest 40" | press the last one |
| Lens, no ticket or fewer than 8 in every part | the map as it is, undimmed; the list says how many merged tickets there are and that 8 in one part begin the comparison | See the tickets |
| Lens, enough tickets, no line | undimmed; "No work often leaves its scope" | close |
| Lens, reading for the first time | undimmed; how many of how many were read | wait or leave |
| Lens, every line ends at a folder | stubs, and **See the tickets**, where *Put on the map* is | put the folder on the map |
| No Git repository, or the website | the View row is absent, as *Workarounds* is | none |

## Copy

| Key | Where | English |
|---|---|---|
| `tickets.line.title` | slice 3 | Linked tickets {n} |
| `tickets.line.this` / `.left` / `.took` | row | This ticket / Left: "{text}" / Took up: "{text}" |
| `tickets.line.before` / `.after` | the presses | {n} more before / {n} more after |
| `tickets.line.deleted` / `.unread` / `.goesOn` | row, end | Deleted / Cannot be read / It goes on; these are the nearest {n} |
| `topology.outside.viewMenuRow` / `.title` | slice 5 | Where tickets often leave their scope |
| `topology.outside.stubKey` | under the map | Leads to a folder that is not on the map; its direction means nothing |
| `topology.outside.said` | chosen line | {k} of the {n} tickets with {a} as their scope also changed {b} |
| `topology.outside.notOnMap` / `.sameDisc` | list | not on the map / Both are inside {parent} here |
| `topology.outside.few` / `.none` | list | {n} merged tickets so far; 8 in one part begin the comparison / No work often leaves its scope |
| `topology.outside.seeTickets` / `tickets.relations.showOnMap` | the two ways | See the tickets / Show on the map |

The Korean drafts go straight into `messages/ko`.

## Out of scope

A page or a figure for long lines of work; links typed by hand; the index in slice 3; Hex and Neural; the lines on a concept's card; writing a ticket from the map.

## Acceptance criteria

1. **The line is whole and true.** Given T-1 whose leftover T-4 took up, whose leftover T-9 and T-10 took up, then T-4 shows T-1, itself, T-9 and T-10 with their states, and a ticket that only mentions T-4 in its text is absent. *Rust test, new.*
2. **It ends.** Given files edited by hand so that two tickets name each other, and a chain of 200, the walk answers within 200 ms with each ticket once. *Rust test, new.*
3. **Opening is no slower.** Given a ticket without a link, no further question is asked; with one, the ticket stands before its line comes, and nothing above the line moves. *Component test and `tickets::measure_tests`.*
4. **Nothing lost.** Every line that *T-460 wrote* shows today is reached, in at most one press more. *`tests/e2e/tickets/`, extended.*
5. **Same lines.** The tab and the lens name the same lines, numbers and counts for one repository. *Contract test, new.*
6. **The map is no slower.** With the lens closed no frame, no question and no load is added; with it open the frame time stays within the spread measured before with *Workarounds* open, on the same map. *The map's frame measure, before and after.*
7. **No invented place.** Given a line to a folder, no disc, name or pick target appears for it on the canvas. *Unit test of the marks, new.*
8. **It can be read.** Five lines over the largest map of the tests: no number under another number or a name, in both themes. *`pnpm ui:look`, a fresh product designer.*

## Risks

- **Slice 3 stays unseen**: hardly any ticket has a link today. It costs nothing where there is none; count linked tickets once 200 exist.
- **The map lens is a third door to one fact** (tab, line, map). It repeats no act, only shows. If nobody opens it from *View*, the row goes and *Show on the map* stays.
- **Lines on the map can be read as dependencies.** They are drawn apart from relations (the lens's own ink and numbers), and the sentence says what they are.

## Guesses

Three each way, 40 tickets, 200 ms and five lines on the map were set by eye.

## Revisions

- 2026-12-31: first draft, after the owner chose all slices, with the product-planner's reading of it (a name that is true of a ticket that gathers many, fixed stubs, a weaker line can be shown).
