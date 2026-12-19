---
title: The ontology says how work flows, and Flow draws it
doc_type: spec
status: historical
area: product
date: 2026-12-05
decisions: [4a783c06, 135d4029]
---

# The ontology says how work flows

## One-minute summary

The owner, who will work as a forward deployed engineer, asked whether the organization
folder really helps, and said that looking at the ontology alone a person must understand
the flow. Today nobody can: the shape has no word for order. A piece of work may say who
does it, which systems it uses, which decisions it needs, and **how many** steps it has. On
the Korean hand-test folder the manual lists five steps in order and a morning of
shadowing saw three, with the hub check done only for lost parcels and over a messenger;
the folder keeps the single line "steps: 5, and steps: 3, accounts differ". The most useful
thing an engineer learns in a first month, where the work as written and the work as done
part, has no place to be written, so the Map is a web and not a path.

This plan gives the shape three words and the folder one drawing:

1. **The shape learns order.** A step is a `work` document that is `part_of` a process; a
   step says `then` to the step that follows it, with an optional `if` (the condition
   under which the case goes that way); a goal says `changes` to the step it means to
   change. Every arrow is a claim with its quote, so the manual's path and the path the
   engineer saw stand side by side, each in its own basis.
2. **The agent writes the steps** from the sources, in the read turn and in one turn asked
   for from the page ("Find the flow in the sources").
3. **Flow**, a new tab of an organization folder: one process at a time, read left to
   right. Rows are the seats that do the work; a step is a mark in its doer's row; an
   arrow wears the basis it rests on; a decision is a gate on the path with who decides
   at which threshold; the systems a step uses sit under it; where a case waits, where
   accounts differ, what is not known, what a measure counts and which step the AI work
   changes are all on the same picture.

The Map gains the same order: a lit `then` line shows its direction, and pressing a
process sends the light along its steps in order.

## Person and moment

An engineer in the second week inside a customer, building an AI assistant for claims
handlers. They have the manual and one morning of shadowing. Before proposing where the
assistant steps in, they must be able to say: a claim arrives here, goes through these
hands and these screens, waits here for three days, and is approved by this seat above
this amount; and the manual says otherwise at these two points. Today they draw that on a
whiteboard, photograph it, and it is out of date by Friday.

## Why Atlas and not a diagram tool

A diagram tool draws boxes the person types; nothing says where a box came from, and the
drawing dies when the facts move. Here each step and each arrow is a claim quoting a
source, marked written, said or seen: the picture is the folder, read again whenever the
folder changes, and it can show **two accounts of one process at once**, which a drawn
diagram cannot without being drawn twice. An agent that reads the folder gets the same
order as typed facts.

## What already worked elsewhere

- **Rows by who does it, time left to right.** Rummler and Brache, *Improving
  Performance* (1990): the cross-functional map, whose value is the hand-offs between
  rows, where work waits.
- **Waiting drawn apart from doing.** Rother and Shook, *Learning to See* (1999): a value
  stream map puts the time a case waits under each step, and that line, not the boxes, is
  what people act on.
- **The model against what happened.** van der Aalst, *Process Mining: Data Science in
  Action* (2nd ed., 2016), conformance checking: lay the described process over the
  observed one and mark where they part; skipped and inserted steps are the findings.
- **Go and see.** Shadowing as the source of the observed path is the oldest practice in
  the field (Ohno's "go and see", described in Liker, *The Toyota Way*, 2004).
- The earlier public reading for this product (job postings and first-person accounts)
  ranked "map the as-is work" first among a deployed engineer's jobs.

What does not work: a notation with dozens of symbols that only a specialist reads (the
common complaint about full BPMN); a map nobody can trace to a source; a "to-be" map drawn
before the "as-is" is believed.

## The shape

Three additions to `organization/_template.md` and the judge, nothing removed.

| type | says | value | how many |
|---|---|---|---|
| work | `part_of` | → work: the process this step belongs to | one |
| work | `then` | → work: the step a case goes to next | many |
| goal | `changes` | → work: the step or process this goal means to change | many |

A claim that says `then` may carry `if`: the condition under which a case goes that way,
one line, as the source gives it. `if` is refused on every other word.

Rules the judge and the readers apply:

- `then` joins two work documents of the same process (both `part_of` the same work, or
  one is the process itself when a source gives no finer step). A `then` to itself is
  refused.
- `then` is "many" by design: two arrows out of one step are a branch, and two arrows
  resting on different bases are two accounts. Nothing is a disagreement to rule on; the
  drawing shows both. What Atlas computes instead, per process:
  - **only written**: a step or arrow that rests on `written` claims alone while the same
    process has `seen` claims that go around it (the manual's step nobody was seen doing);
  - **only seen or said**: an arrow no written claim has (what the manual does not say);
  - **no doer**: a step with no standing `done_by` (not known);
  - **a loop**: arrows that return to an earlier step are kept and drawn as returns.
- The first steps of a process are those no `then` points to; the last, those that say
  none.
- `steps` (the number) stays: a source may give only the number. When the folder holds the
  steps themselves, the count Atlas shows is the folder's own, and a `steps` claim that
  differs from it is shown beside it.
- `takes` on a step is how long that step takes or waits, as the source gives it.

A person document is still never written; a step's doer is a seat or a unit.

## What is built

### Reading

The read-sources request gains a step after the facts: for each piece of recurring work a
source describes in order, write the steps as `work` documents `part_of` it, each `then`
with its quote, an `if` where the source gives a condition, and keep a manual's path and
an observed path as separate claims. The Flow page offers **Find the flow in the sources**
for a process with no steps, built like "Find measures in the sources" (one turn, the
shape file refreshed first, the sources that cite the process and the newest unread ones,
writes inside `organization/work/` and open questions only, what arrived said when it
ends).

### Flow, the tab

Route `/flow`, in an organization folder's rail after Map. The app only; the website shows
it in no folder.

- **Which process.** The processes (work documents that have steps) are a short list at
  the left, most steps first; a folder with one shows no list. A work without steps is
  listed under "No steps yet" with the find action.
- **The drawing.** Rows are doers (a seat or a unit), in the order a case first reaches
  them, each row named at its left edge. A step is a mark in its doer's row, placed left
  to right by its place in the order (the longest way from a first step); a step with two
  doers sits in the first and is tied to the second. An arrow is drawn in the basis it
  rests on, the same three strokes the Map uses, with an arrowhead (an arrow here is
  order); an `if` is a short label on its arrow. An arrow that goes around a step arcs
  over it.
- **Gates.** A decision a step `needs` is a diamond on the way out of that step; its
  thresholds are short rows beside it, each with who decides. Two accounts of who decides
  wear the differ mark.
- **Under a step**: the systems it uses, as small named chips; `takes`, when a source
  gives it, as a quiet duration, drawn wider the longer it is so a wait reads as a wait.
- **On the same picture**: a step only the written account has is drawn hollow; a past-due
  or open commitment about a step's system hangs from that chip; a measure of a goal that
  `changes` the process is a bracket over the steps with its latest value and target; the
  step a goal changes carries that goal's mark.
- **Reading two accounts.** The key's three basis rows are pressable and hoverable: over
  "Seen" every seen arrow keeps full ink and the rest recede, so the path as it was seen
  reads alone; the same for "Written" and "Said". Nothing is hidden and nothing moves.
- **Arrival.** A light travels the process once from its first step to its last along the
  seen path when there is one, else the written; under reduced motion nothing travels.
- **Pressing a step** opens the Map's compact panel for that document at the right inset;
  nothing else changes. Keyboard: arrow keys walk the steps in order and across rows.
- Adding by hand uses the Map's forms: a new step from the row's end, an arrow drawn from
  one step to another with one sentence of how you know.

### The Map

A `then` line is a relation like any other at rest. Lit, it shows its direction with an
arrowhead; pressing a process lights its steps and sends the light along them in order.

## States

| State | What is shown |
|---|---|
| No work has steps | One stage: what Flow draws, and Find the flow in the sources |
| A process with one account | The path in that basis; the key rows of the others are absent |
| Written and seen part | Both; hollow steps for only-written; arcs for arrows that go around |
| A step with no doer | Its mark sits in a row named "Not known yet" |
| A loop | The return arrow runs under the row, back to the earlier step |
| 40 steps | The drawing scrolls sideways inside its pane; rows keep their names in view |
| A turn running | The find action's own state; the drawing re-reads when the folder changes |
| Reduced motion | No travelling light; emphasis changes at once |

## Acceptance criteria

1. The judge accepts `part_of`, `then` (with and without `if`) and `changes` on the types
   above and refuses each on any other type, `if` on any other word, a `then` to itself
   and a `then` across two processes, each refusal with a neighbour that passes.
2. The crate answers a process's flow from a fixture folder: steps in order with their
   layer, doers, systems, gates with thresholds, arrows with basis and `if`, and the four
   computed marks (only written, only seen or said, no doer, loop), golden-tested with a
   fixture that holds a manual's five steps and an observed three.
3. On that fixture the drawing shows five steps, two hollow; hovering "Seen" in the key
   leaves three steps and their arrows at full ink (journey reads the page's state).
4. Find the flow sends one request that names the process and the shape file, holds every
   folder value in a data block, and a double press sends one.
5. The answers that existing readers give (the Map's input, the overview, the report) are
   unchanged for a folder without the new words (their golden files do not move).
6. Used by hand in the installed app on the Korean hand-test folder with a real agent:
   after one find turn the lead can say the claims process out loud from the drawing,
   point at where the manual and the morning of shadowing part, and name the step where a
   case waits longest, without opening a source.

## Out of scope

Data that moves between systems as its own arrows; a "to-be" process drawn beside the
"as-is"; simulation; times computed from event logs; BPMN import or export; more than one
process on one drawing.

## Risks

- **A finer shape costs the agent accuracy.** Steps are where sources are vaguest. The
  field trial of the read request runs before the shape change merges, on the hand-test
  folder and one English folder, and counts invented steps and arrows without a quote.
- **Two granularities.** One source says "assess", another "look up the rate, then
  compute": the agent is told to keep a source's own steps and join them with `part_of`
  only when the source does; a step inside a step is drawn one level deep.
- **A new tab.** The owner said the rail may grow; the Map stays the web, Flow the path.

## Revisions

- 2026-12-05: first draft, after the owner asked whether the organization folder really
  helps a deployed engineer and said the ontology alone must make the flow understood.
- 2026-12-05: the shape and the answer built. Decided beyond the plan: `if` is at most
  80 visible characters, a fact's value's limit, and is refused on every word but `then`
  (`if-not-on-then`, `bad-if`); the three words on another type keep the table's
  `unknown-relation`, and a target of the wrong type `target-type`; a work `part_of` itself
  is `part-of-itself`, every `part_of` on a ring is `part-of-ring` (no one claim of a ring is
  more wrong than another), and a `then` whose ends share no process is
  `then-across-processes`. Every one is set aside at a write, never refused: the two that read
  other documents depend on writes the same turn may still bring. Only claims no person ruled
  out count for the ring and the process, whatever their dates. The process itself is a step
  of its own flow only when a `then` joins it to a step, and is never counted. The walk that
  finds returns follows written arrows first, so the manual's order decides which arrow of a
  loop returns. A step rests on its `part_of`, its arrows and its doers; only written needs
  an arrow with a seen claim going around it; only seen or said is marked only where the
  process has a written arrow; a `steps` answer is compared with the count of its own basis,
  or with all steps when none rests on that basis. The report and the brief before a meeting
  leave `then` and a step's `part_of` out of their places, and the brief out of a seat's last
  word; the overview, the signals and the Map read them as any relation, and the org chart
  reads only units.
- 2026-12-05: the read request's step and the find request are written in Korean as well as
  English, since a Korean reader sees the request in the conversation; any other locale gets
  the English words and the line asking for an answer in its language.
- 2026-12-05: the Flow tab built (`/flow`). Decided beyond the plan: the panel offers only
  Open in Organization, since the Map reads no search parameter that selects a node and the
  slice added none; a gate lists its thresholds and then one "decided by" line, since the answer
  does not pair a threshold with its decider; a seat that holds no step gets no row, and a
  step's second doer appears in its panel only; the process list also shows when one process
  stands beside work without steps; Flow has no place in the bottom bar; every arrow out of a
  gated step leaves from its gate. After the first look: each arrow is one smooth curve (two
  halves meeting level where a single S finds no room) and columns move apart until no arrow
  meets a mark or a word; a row is as tall as its own words need rather than all one height;
  a condition and a goal's value are set whole; the panel takes its place beside the drawing
  instead of over it, and the key is one line beside the row names.
- 2026-12-05: after an independent review and a real find turn. The drawing is built by
  construction, not searched: the old layout wrapped a condition by calling itself and moved
  columns apart until nothing met, which made one 80-character condition 57 million measures
  and 40 steps 9.6 s, re-run on every resize. Now each arrow takes one fixed shape, gaps and
  rows reserve the room their lanes and conditions need, a condition stands over its arrow where
  it leaves, and a resize only spreads the settled columns. The layout stays in TypeScript,
  where the browser gives the sizes of words, and runs once per process; if a process of real
  size still settles slowly, it moves to `map-layout` with measured boxes passed in. A step's
  count and whether its takes differ come from Rust. A `then` between a process and one of its
  own steps is set aside (`then-with-own-process`) and never draws the process as a step: a
  real turn wrote one for a step its sources placed only "for loss cases", and the process drew
  as step 2 of 7. The read and find requests now say that a `then` joins two steps, that its
  quote gives the order, that a step placed only in some cases gets an open question instead of
  a `then`, and that a doer is written only where a source names one for that step. A step that
  names no doer stands in the row of its process's one doer, still marked as not stated for
  the step: on the real folder four of six steps named none and the rows stopped meaning
  anything.
  Not built: an arrowhead on a lit `then` on the Map, and the light along a pressed process
  (the Map's own light reads no order yet); adding a step by hand from the Flow tab (the Map's
  forms are the only hand write, and Flow links to Organization). Built differently: `takes` is
  words beside the step, one value per account, not a mark drawn wider (a length read as a
  duration would claim a scale no account gives); a goal that changes the process is a chip
  beside the process name, not a bracket over the steps (a bracket fights the row names and
  the skip lanes for the same room). Left for later: one set-aside `part_of` makes every
  `then` at that step read as across processes until the next read; `if` is shown only in Flow.
- 2026-12-05: after a run on a second real folder (order processing, eight steps) a step no
  `then` touched was drawn first and read as the start. Rust now numbers only ordered steps
  and puts the rest after them, apart under "Order not stated". A commitment's due words
  take a line of their own, so no line under a step outgrows its column and the five-step
  drawing fits a 1440 window. The header says what it counts and what the screen is for,
  and the transfer sentence names the action it is about.
- 2026-12-19: status set to historical. Built: /flow route, process_flow.rs; only an arrowhead and a light detail are named as not built.
