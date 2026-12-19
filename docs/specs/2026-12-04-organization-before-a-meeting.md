---
title: Before a meeting, the organization folder's brief for the people in the room
doc_type: spec
status: historical
area: product
date: 2026-12-04
decisions: [4a783c06]
---

# Before a meeting

## One-minute summary

The organization folder (`2026-12-04-organization-folders.md`) was planned around two moments
of a forward deployed engineer's day: twenty minutes after a meeting, and twenty minutes before
the next one. The first version serves the first moment (read the new sources, see where
accounts differ, rule on them). This adds the second.

The person says which seats will be in the room. Atlas answers with one page: where the people
in the room said different things from each other, what each could answer, which disagreements
each could settle, what each promised and what they are owed, what others said about them that
they have not said themselves, and their own last word. Every line is a claim already in the
folder, with who said it, when, the file and the exact words. A script writes the page; no
agent does, and nothing leaves the computer.

## Person and moment

The same engineer, twenty minutes before a meeting, who today scrolls back through notes to
remember what this person said last time and what they promised. The question is "what must I
not leave this room without asking?", and the cost of a wrong answer is another week.

## Why a script and not an agent

The folder's rule is that an agent only reads sources into claims, and every figure a person
acts on is computed. A brief an agent wrote would be a summary the person has to trust; this
one is a selection of claims the person can check line by line. It also works offline and
costs nothing to ask twice.

## What already worked

| Pattern | Where | What is reused |
|---|---|---|
| A list on the left decides what the right side shows | this screen's list and detail | the same two columns |
| A checklist copied as Markdown | "Copy what to ask" on this screen, the Unknowns checklist | the copy action and its form |
| The folder is read in Rust and the screen draws the answer | `organization_overview` | one more command beside it |

## The room and the seats

A seat is a role document with no standing `ended`. The seat list shows every seat with its
title, its holder (the standing `held_by`, when there is exactly one), its unit's title (the
standing `in`), and how many lines the brief would hold for it. Seats with the most lines come
first, then by title.

The room is the seats the person ticks, in the order ticked. It is kept in the address
(`room`), so a brief can be reopened and survives a reload. A slug in the address that is no
seat is dropped silently.

Below, "names the seat" means a link whose target is the seat, or the unit the seat is `in`
(shown as "their unit").

## What the brief holds

In this order, most useful to act on first. A section with nothing is not shown; a seat with
nothing in any section says so in one line.

**1. Between the people in this room** (only with two or more seats). Every place where
accounts differ (the overview's own list) in which two different standing answers each rest on
a `said` claim by a different seat of the room. Each side shows its answer, who said it, when,
and the words. These can be settled by asking in the room, so they come first and are not
repeated under a seat.

Then, for each seat in the room:

**2. Ask them.** Open questions whose "ask" names the seat, each under its document's title.

**3. They could settle.** Places where accounts differ, not already under 1, where the seat
said one of the standing answers, or one of the standing answers names the seat, or the seat
is the standing answer to `decided_by`, `owned_by` or `done_by` on that document. Each says
which of the three it is.

**4. They promised, and they are owed.** Commitments whose standing `promised_by` names the
seat and whose standing `state` is neither `done` nor `dropped`: title, due date, state, and
whether the date has passed. Then the same for `promised_to`. Past due first, then by date.

**5. Said about them.** The overview's secondhand rows about the seat or their unit, where the
seat is not among those who said it: the goal, wanted or opposed, and who said so. It is the
one thing worth hearing from them directly.

**6. Their last word.** The standing claims the seat itself said, newest first, five at most,
with the count of the rest.

Claims that are set aside or ruled out never appear, as everywhere on this screen.

## Flow

1. On Organization, the person presses **Before a meeting**. The button stays where it is and
   pressing it again returns to the screen as it was, with its selection.
2. The drawing and the figures give way to two columns: the seat list on the left, the brief
   on the right. With no seat ticked the right side is a quiet stage saying to tick who will
   be in the room.
3. The person ticks seats. The brief follows each tick; the address follows too.
4. A line of the brief opens its document in the screen's ordinary detail (the meeting view
   closes, the document is selected), and Back returns to the brief.
5. **Copy the brief** puts the page on the clipboard as a Markdown checklist, headed with the
   date and the seats, each line with its quote and its file.
6. After the meeting the person drops the notes into Sources and presses Read the new
   sources, which is the first version's flow.

## States

| State | What the person sees |
|---|---|
| No seats in the folder | The stage: no seat is on file yet; read the sources first |
| Seats, none ticked | The seat list, and the stage asking who will be in the room |
| Seats ticked, nothing on file for any | Each seat's name and one line: nothing on file for this seat yet |
| A brief | The sections above |
| The folder cannot be read | The screen's existing failed state with Read again |
| A read-the-sources turn is running | The brief stays as it was and is read again when the turn ends |

Keyboard: the seat list is one tab stop, Up and Down move, Space ticks. The brief's lines are
buttons in reading order. Narrow widths stack the list above the brief.

## Copy

| Place | Sentence |
|---|---|
| The opener | Before a meeting |
| Stage, no seats | No seat is on file yet. |
| Its second line | Read the sources first; the seats come from them. |
| Stage, none ticked | Who will be in the room? |
| Its second line | Tick the seats. Atlas lists what to ask each and what they could settle. |
| Section 1 | They said different things |
| Section 2 | Ask |
| Section 3 | Could settle |
| Why, in 3 | said one side · is one of the answers · decides this |
| Section 4, two halves | Promised · Owed to them |
| A date that passed | Past due |
| Section 5 | Said about them |
| Section 6 | Last said |
| The rest, in 6 | {count} more |
| "Their unit" mark | through {unit} |
| A seat with nothing | Nothing is on file for this seat yet. |
| The action | Copy the brief |
| After copying | Copied |

## What the command answers

`organization_meeting_brief(rootPath, room, today)`, in Rust beside the overview, reading the
folder the same way:

- `seats`: every seat, `{ slug, title, holder, unit: { slug, title } | null, lines }`.
- `room`: the seats of `room` that exist, in the order given.
- `betweenThem`: places `{ slug, title, says, sides }`, a side being
  `{ answer, to, claims, saidBy }` with the overview's claim shape and the room's seats that
  said it.
- `people`: one per seat of the room, `{ seat, ask, couldSettle, promised, owed, saidAbout,
  lastWord, lastWordMore }`. Every reference to a document carries its slug and its title, so
  the screen needs nothing else to draw the page.
- A row of `lastWord` is one utterance, not one claim: standing `said` claims by the seat with
  the same source, quote and date are one row, which carries `alsoBacks`, the count of the
  other claims resting on those words. `lastWordMore` counts utterances.

The seat list's `lines` is the count of sections 2 to 5 for that seat alone.

## Edge cases

- **A seat with two standing holders, or none.** The holder is left out; the seat is still
  listed by its title.
- **Two seats of one unit in the room.** A line that names the unit appears under both, marked
  "through {unit}".
- **A seat that ended.** Not listed. What it said still counts on the screen's other views.
- **A unit, not a seat, will be in the room.** Not in this version: a unit's lines reach the
  brief through its seats.
- **A large folder.** One more read of the folder per change of the room; the read is the
  overview's (0.15 to 0.20 s at 5,010 documents). The brief itself is bounded by the room.

## Privacy

The brief shows nothing the screen does not already show, and adds no place for an opinion of
a person. "Said about them" is the shape's `wanted_by` and `opposed_by` about a seat or a
unit, each with who said it; it is there so the person asks instead of assuming.

## Out of scope

- A brief written or summarised by an agent.
- Calendar or invitation reading; the person ticks the seats.
- Saved rooms with names.
- Units ticked directly.
- A document for the customer, and a handoff document (Later in the folder's plan).

## Slices

1. **Rules.** `organization_meeting_brief` in the crate and its command, with a golden test on
   the committed fixture and a case for each section's rule.
2. **Screen.** The opener, the two columns, the copy action, the address, the states, in en,
   ko, ja and zh, with browser journeys on a stubbed bridge.

## Acceptance criteria

1. In a folder where two seats said different standing answers to one relation, a room of
   those two lists that place under "They said different things" and under neither seat; a
   room of one of them lists it under that seat's "Could settle". The brief of the committed
   fixture for the claims team lead and the finance lead is kept as a golden file.
2. For each of sections 2 to 6 a unit test holds a case that lists a line and a neighbouring
   case that must not (a question naming another seat, a commitment already done, a stance
   the seat said itself, a ruled-out claim, a sixth claim).
3. A claim that is set aside or ruled out appears nowhere in the brief.
4. Ticking and unticking a seat changes the address, and a reload shows the same brief.
5. The copied text is a Markdown checklist that names the date, the seats, and for every line
   its quote and its file.
6. Pressing the opener twice returns the screen with the selection it had.
7. No agent session starts and no network request is made by opening the view, ticking seats
   or copying.

## Risks

- The room's seats are what the sources named; a person the sources never placed in a seat
  cannot be ticked. The stage says where seats come from.
- "Could settle" is a guess at who knows. It says why it listed each line so the person can
  discount it.

## Revisions

- 2026-12-04: first version, after the organization folder's first version was reviewed and
  its owner left the next step to the lead.
- 2026-12-04: after the screen was built on the real answer: one sentence that backs five
  relations was shown five times under Last said. A row is now one utterance with a count of
  the other claims it backs; Last said rows are compact (two lines, no source line), and each
  section's title carries its count.
- 2026-12-19: status set to historical. Built: its revision reviews the screen built on a real answer; crates/organization-documents/src/meeting_brief.rs.
