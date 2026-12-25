---
title: The org chart, the organization folder drawn as rooms, seats and what each holds
doc_type: spec
status: historical
area: product
date: 2026-12-04
decisions: [4a783c06]
---

# The org chart

## One-minute summary

The organization folder (`2026-12-04-organization-folders.md`) left a drawn organization for
later, "after the list proves useful". The list answers where accounts differ. It does not
answer the first thing a person new to an organization asks: who sits where, who decides
what, and where is the tension.

This adds a view of the Organization screen that draws exactly that. A unit is a room, a unit
inside it a room inside the room, and a seat a desk in its room with its holder's name. What a
seat or a unit holds (a decision it makes, a system it owns, an access it opens, work it does)
is a mark on it. Where accounts about a holding differ, the mark is the tension colour and
carries its name. What nobody holds sits in a tray at the bottom. Goals run along the top, and
two goals that pull against each other sit side by side with the pull drawn between them.
Pressing a seat, a holding or a goal dims everything unrelated and draws the few lines that
matter; the screen's detail panel on the right says the rest.

It is drawn with the page's own elements, not with the code map's canvas, and it uses none of
the map's shapes: no dots, no stars, no radial layout, no tree of cards and branches.

## Person and moment

The engineer in the first week at a customer, and anyone the folder is handed to: "show me
this place". And the same engineer before a decision meeting: "who is for this, who is
against, who actually decides, and who only heard so".

## Directions considered

Two were drawn on the probe organization (58 documents) and judged by the owner's standing
rules: meaning by form and position first, legible in five seconds, never mistaken for the
code map, detail in the compact right panel.

| Direction | Verdict |
|---|---|
| **Rooms and seats** (chosen) | Who sits where is position; who holds what is a mark in place; tension is a colour in place. Needs a folding rule to hold at two hundred seats, sketched and adopted below. |
| An authority table: seats as rows, decisions, systems and goals as columns | Scales down the page but fails the five-second reading: column titles must be vertical and truncate to the same prefix, it grows in both directions, and where a seat sits is only an indent. |
| A reporting-line chart, a force-directed or radial graph | Not drawn: the first is the card-and-branches tree and the second the look of the code map, both already rejected for the map; the probe sources also give almost no reporting lines. |

## What is drawn

**Rooms.** A unit with a standing `part_of` is drawn inside that unit; a unit without one is a
top-level room. A unit with a standing `ended` is a hatched room with its title struck and the
date. A room's header carries its name and the marks of what the unit itself holds.

**Seats.** A seat is a tile in the room of its standing `in`: its title, and its holder's name
when exactly one `held_by` stands. A seat with no holder on file has a dashed outline and says
so. A seat with a standing `ended` is hatched and struck. On the tile, at the right: the count
of open questions that name it, and a past-due mark with the most days late when it made a
promise that is past due.

**Not placed.** Units with no `part_of` that hold no seat and are part of nothing, and seats
with no standing `in`, sit in one dashed zone named "Not placed", beside the tray. The shape
cannot say a unit is outside the organization, so nothing is drawn as "outside".

**Holdings.** On a seat or in a room's header, one mark per thing held, by kind: decides (a
decision's standing `decided_by`), owns (a system's `owned_by`), opens access (a system's
`access_granted_by`), does (a work's `done_by`). At rest a holding whose accounts agree is its
kind's mark alone, grouped with a count per kind; a holding whose accounts differ carries its
name in the tension colour with the differ sign. A written holder that no longer stands is
not drawn at rest; a press shows it.

**The tray.** Decisions with no standing decider, systems with no standing owner and work
nobody is said to do, under the count "Held by no one". These are the questions the folder
itself raises.

**Goals.** A strip at the top with the goals that carry tension: one somebody opposes, one that
pulls against another, or one whose accounts differ. Two goals that pull against each other
sit side by side with the pull between them. A count, "Goals {n}", stays in place and opens
the full list in the right panel.

**Folding, for a large organization.** When the folder has more than 40 seats, every room that
holds seats is drawn folded: a strip with one small cell per seat. A cell is plain for a seat,
filled bright when the seat decides something, in the tension colour and notched when accounts
about it differ, dashed with no holder on file, hatched when ended. The room's header carries
its seat count, its differ count and its past-due count. Pressing a folded room opens it in
place and folds the room that was open. Colour is never the only sign: each state also differs
in shape.

## What a press does

Nothing is a line at rest. A press dims what is unrelated and draws only these:

- **A seat.** Its tile is outlined. Each holding whose accounts differ is joined to the other
  seat or unit said to hold it, in the tension colour. Each promise it made that is past due
  is joined to whom it was promised, in the past-due colour. The right panel shows the seat:
  what it holds, then the sections of "Before a meeting" for that seat alone (ask, could
  settle, promised and owed, said about them, last said), and the action **Add to the
  meeting**.
- **A holding** (a decision, a system, a piece of work). Every seat and unit said to hold it
  is lit, the standing ones full and a paper-only one dotted. The right panel is the screen's
  ordinary detail of that document.
- **A goal.** Seats and units that want it get the "wants" mark, those that oppose it the
  "opposes" mark, hollow when the stance is known only secondhand. A unit or seat that wants a
  goal pulling against it is ringed in the tension colour. The right panel is the ordinary
  detail of the goal.
- **A room.** Folded: it opens. Open: the right panel is the ordinary detail of the unit.

Pressing the same thing again, or the empty floor, or Escape, returns to rest.

## The three views

The page header gains one switch with three positions, which stays where it is: **List** (the
first version's screen), **Org chart**, **Before a meeting**. The address keeps the view. A
folder with at least one unit or seat opens on the org chart; one without opens on the list,
whose stage says to add sources.

## States

| State | What the person sees |
|---|---|
| No unit and no seat on file | The list view, as today |
| Units or seats on file | Rooms, seats, the goal strip, the tray |
| More than 40 seats | Folded rooms; the first room with a differ or past-due count is open |
| A seat, holding or goal pressed | The dimmed chart, the lines, the right panel |
| The folder cannot be read | The screen's failed state with Read again |
| A read-the-sources turn is running | The chart stays; it is read again once when the turn ends |

Keyboard: the goal strip, the floor and the tray are each one tab stop; arrows move within
and between rooms in reading order; Enter presses; Escape returns to rest. Every mark has an
accessible name in words. Narrow widths stack rooms in one column and put the panel below.
With reduced motion the dimming is instant and the lines appear drawn.

## Copy

| Place | Sentence |
|---|---|
| The switch | List · Org chart · Before a meeting |
| Panel at rest, title | Who sits where and holds what |
| Its line | Press a seat or a goal and what is around it lights up. |
| No holder | No holder on file |
| Ended | Ended {date} · Ended, date unknown |
| Zone | Not placed |
| Tray | Held by no one |
| Kinds of holding | Decides · Owns · Opens access · Does |
| Goal strip | Goals · Goals {count} |
| Stances | Wants · Opposes · Only heard · Wants a goal that pulls against this |
| On a seat | {count} to ask · {days} days past due |
| Folded header | {count} seats |
| Seat action | Add to the meeting |
| Legend entries | Accounts differ · Only on paper · Ended · No holder on file · Past due |

## What the command answers

`organization_chart(rootPath, today)`, in Rust beside the overview:

- `units`: `{ slug, title, partOf, ended, holds, seats, differ, pastDue }`, the counts over
  the unit's own seats and holdings.
- `seats`: `{ slug, title, unit, holder, ended, holds, ask, pastDue, promises }`, `pastDue`
  being `{ count, daysLate }` or null and `promises` the open promises it made, each
  `{ slug, title, to, due, pastDue }`.
- A holding: `{ slug, title, short, type, hold, differs, others }`, `hold` one of `decides`,
  `owns`, `opensAccess`, `does`; `others` the other standing holders of the same relation and
  `paperOnly` holders a written claim names and no standing answer does; `short` the part of
  the title after a dash when the title has one.
- `goals`: `{ slug, title, wantedBy, opposedBy, pullsAgainst, differs, tension }`, a stance
  being `{ who, secondhandOnly }`. A goal another goal pulls against carries tension too, so the
  pair sits side by side.
- `heldByNoOne`: holdings with no standing holder, by type.

Every rule is the overview's own (standing, retired, secondhand, past due); the command adds
only the grouping.

## Edge cases

- **A unit said to be part of two units.** Accounts differ: it is drawn in the first standing
  answer's room with the differ sign on its header, and the detail shows both.
- **Containment that loops.** The unit that would close the loop is drawn at the top level.
- **A holding held by a unit and by a seat of that unit.** Drawn on both.
- **Long titles.** A mark's name is at most one line; the full title is its accessible name
  and is in the panel.
- **Very large folders.** Past ten thousand documents the overview itself needs paging
  (the folder plan's Later 7); the chart inherits that limit.

## Design

- Elements, not a canvas: rooms and tiles are laid out by the page, lines are one overlay
  drawn only on a press. No renderer is added.
- Two colour meanings beyond the screen's: tension (accounts differ, opposes, pulls against)
  and past due. Both are aliases of ramps the design system already has, added as tokens with
  their meaning stated; nothing else on this view may use them.
- Motion: the dim and the lines use the existing durations; nothing loops; the reduced-motion
  equivalent is stated above.

## Out of scope

- Reporting lines (`reports_to`) as drawn structure; the detail still lists them.
- Dragging, editing or creating from the chart.
- Zoom and pan.
- A chart of systems and work on their own.
- Printing or exporting the picture.

## Slices

1. **Rules.** `organization_chart` in the crate and its command, with a golden file on the
   committed fixture and a case per rule.
2. **Screen.** The three-position switch, the chart, the presses, the folding, the tokens, in
   en, ko, ja and zh, looked at in captures at 1920, 1440 and 820.

## Acceptance criteria

1. On the committed fixture every unit is a room inside its `part_of`, every seat is in the
   room of its `in`, and a seat without `in` is in "Not placed".
2. A decision with two standing deciders shows the tension mark with its name on both, and
   pressing either seat joins the two; a decision whose accounts agree shows no name at rest.
3. A decision with no standing decider is in the tray and on no seat.
4. Pressing a goal marks those who want it and those who oppose it differently, and a stance
   known only secondhand differently again, each also distinguishable without colour.
5. With 41 seats the rooms are folded and exactly one is open; opening another folds it.
6. Nothing is drawn as a line at rest.
7. The switch keeps its place across the three views and the address restores the view.
8. Every mark is reachable by keyboard and has a name in words; contrast floors hold in dark
   and light.

## Risks

- Density: the probe organization (12 units, 12 seats, 8 goals) fills most of a 1920 screen
  with every room open. The fold at 40 seats is a first guess to be tuned on a real folder.
- The chart makes tension visible about named seats. It shows only claims with their
  sources, and the shape still has no place for an opinion of a person.

## Revisions

- 2026-12-04: first version. Two directions were drawn on the probe organization before this
  was written; the chosen one adopts the reviewer's three corrections (fold large rooms, name
  only holdings whose accounts differ, show only goals that carry tension).
- 2026-12-04: after the rules were built and run on the probe organization: its size is
  stated as counted (12 seats, not 23), and a goal that is pulled against carries tension.
- 2026-12-04: after the screen was built and looked at: days past due carry their unit, the
  rest legend names the goal strip's marks, an open room's tiles fill its width, and top-level
  rooms are dealt into columns by weight so no column stands half empty.
- 2026-12-08: the legend says "Only on paper", the words the flow uses for the same thing.
- 2026-12-19: status set to historical. Built: organization_chart.rs; revisions record the built screen through 2026-12-08.
- 2026-12-25: a folder that holds a work opens on the list, which is ordered by its work; one with a unit or a
  seat and no work still opens on the org chart.
