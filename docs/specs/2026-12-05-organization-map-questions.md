---
title: The organization map answers questions, find a seat, find the way to it, see what changed
doc_type: spec
status: historical
area: product
date: 2026-12-05
decisions: [5fa6ae74]
---

# The organization map answers questions

## One-minute summary

The organization Map draws a customer's organization and lets the engineer add to it. The
owner, who will work as a forward deployed engineer, used it on a real folder and said it
is thin: next to the codebase map it does little, and it is hard on the eye. The second
complaint is being fixed now (quiet lines, a size rule, three outlines, a short panel).
This plan is the first complaint.

A drawing of everything is what people stop using: users of whole-graph views call them
"a bunch of dots" and keep only the view around one node, and the tools that last start
from a search or from the person's own node, show its neighbours and let the person step
outward. So the Map gets the three things an engineer asks of an organization, each
without a mode to switch into:

1. **Find.** Type a name; the map flies to it.
2. **The way.** From any document to any other: "who stands between me and the person who
   can grant access to the claims system". Every shortest way lights, hop by hop, each hop
   named by its relation.
3. **What changed, what to ask.** One strip counts what is new since a day the engineer
   picks, where accounts differ, what is not known and what is past due; pressing a count
   walks the camera through those places one at a time.

Around them: a pressed document can show one step further out; each unit's documents sit
inside a soft outline in that unit's light, so the organization reads as regions; a
selection sends light along its lines as the code map's does; and from a document the
engineer can hand the agent one job, **fill what is not known here from the sources**.

## Person and moment

An engineer placed inside a customer to build an AI system, in the second week. They have
read twelve documents and sat in five meetings; the folder holds 50 documents. Before a
call they need to know who signs off a change to the claims system and who they have to
go through to reach that person. After a week away they need to see what the agent read
in while they were gone. Today they scan a web of 50 marks for a name.

## Why Atlas and not a whiteboard or an org chart tool

A whiteboard has no sources: a line is a line. An org chart shows reporting lines and no
decisions, systems or promises. Here every hop of a way rests on a quoted sentence, marked
seen, written or said, so "go through the security lead" comes with who said so and when,
and a way that rests on hearsay looks different from one that rests on a signed document.

## What already worked elsewhere

- **Search first, then the neighbourhood, stepping out by degree.** van Ham and Perer,
  "Search, Show Context, Expand on Demand" (2009): for a person who half knows what they
  want, an overview of the whole graph is not practical; start from the searched node.
  Kumu's focus (current documentation) hides what is beyond N steps and widens with one
  key. Users of a note tool's global graph report keeping only the local one (forum
  thread, 2023 to 2024).
- **A way between two entities**, all shortest ways, limited by relation type (Esri
  ArcGIS Knowledge "Find paths", current documentation). One of several equal ways shown
  alone surprises people (Neo4j Bloom documentation). Finding a path is the task where a
  node-link drawing beats a matrix (Ghoniem et al., 2004).
- **Outlines drawn over the layout**, not a regrouped layout (Collins, Penn and
  Carpendale, "Bubble Sets", 2009).
- **Fade, do not hide** (Kumu "showcase").
- **Changes shown on return**: in a month-long field study people valued the unexpected
  changes most (Teevan et al., 2009 and 2010); a returning user wants changes sorted into
  kinds with detail on demand (ChangeCatcher, 2018).
- **A layout that stays where it was left**: among the longest-running requests of a
  note tool's graph (forum thread); the map already holds positions for the session.

What did not work: the whole graph as the only view; a layout that moves on every open;
many encodings stacked at once; demanding formal structure while capturing (Shipman and
Marshall, "Formality Considered Harmful", 1999). No public field report says that asking
an assistant from a selected node helps or fails: that part of this plan is a bet, kept
small, and every sentence it writes carries its quote like any other claim.

## What is built

### Find

A field in the Map's header, also reached with `/`. Typing lists documents by title (and
by a role's holder's seat name), type mark first, best match first; arrow keys move,
Enter flies the camera to the document, selects it and opens its panel; Escape returns the
focus to the map and leaves the camera where it is. Matching is the name matcher the app
already has in Rust. No result says so in one line and offers "Add a document named …".

### The way

In a document's panel: **Find the way to…**. The map enters the pick state it already has
for drawing a relation (press a document, or type its name in Find). Atlas then lights
every shortest way between the two, hop by hop in order, each hop wearing its basis
pattern and its relation word; documents off the ways recede. A small card at the map's
top lists the way as a sentence per hop ("Field engineer → reports to → Claims team →
decided by → Claims lead"), each hop pressable, with the weakest basis on the way named
("one hop is hearsay"). When the folder marks the engineer's own seat (a role whose
`held_by` is "me", or the one the person chooses once and the folder keeps in its own
file), the Find field offers "From me" so the common question takes one step. No way:
one sentence, and what separates the two (the nearest pair of documents the folder does
not join).

Ways are found in Rust over the standing links, undirected for reach and reported with
each link's own direction, at most six hops, at most eight ways; a relation whose
accounts differ counts as a hop and is marked.

### One step further, and the light

A pressed document shows its neighbours as now; **+** shows their neighbours too (two
steps), **-** returns. Selecting sends one light along each lit line from its source to
its target, reusing the code map's light layer, and rests within 900 ms. Under reduced
motion the lines light at once.

### Regions

Each unit that holds three or more documents (its roles, and the documents whose home it
is) is outlined: a soft concave shape over the layout as it is, filled with that unit's
light at low strength, the unit's title at its edge. Units nested in a unit sit inside
its outline. The light's hue is chosen per top-level unit from a ramp of four through
tokens; a document's own ink does not change. Far out, the outlines and unit titles are
what remains readable.

### What changed, what to ask

A strip at the map's top left: **New since** a day (default: the day before the folder's
latest read; the person can pick), **Accounts differ**, **Not known**, **Past due**, each
with its count. Pressing one walks: the camera glides to the first such place and marks
it; the strip shows "2 of 7" with next and previous; Escape or pressing the count again
ends the walk. New-since marks documents and lines whose newest claim is dated on or
after that day. Nothing is filtered away: the rest of the map recedes while walking.

### One job for the agent

In a document's panel, when the document has a not-known place or an open question:
**Look in the sources**. One agent turn in the folder's conversation: it reads the
sources that cite this document and the newest unread ones (the read limit) and writes
only claims and open questions on this document and the documents it names, each with
its quote; the request is built like the read-sources request. When it ends, the panel
says what arrived. The agent's provider traffic is the agent's; the line that says so is
shown where the action is.

### Taking back

A document made by hand can be removed from its panel while nothing else in the folder
names it, and the session's hand writes can be undone newest first, not only the last.

## What the mockups showed

Five mockups were drawn from the real 54-document folder's layout at 1920 by 1080 and sent
to the owner before anything was built (attached to the pull request, not committed).

- **The way** and **the walk** read at once: the card or the strip leads, then the lit
  places. The way card is dense when three ways share their first hops; shared hops are
  written once.
- **Regions** make the organization read as areas, with four hues on the cool side
  (oklch 0.70 0.09 at hues 262, 200, 150 and 318) so amber and red stay the only warm
  marks, filled at 10 percent, a nested unit with no rim of its own. One hue for every
  region was tried and melts neighbouring units into one area. Still wrong in the mock: a
  region of one or two documents reads as a blot (hence the floor of three), a region's
  name can sit on the baseline of a document's title and read as one phrase, and a
  document that is not a member sits in a visible bite of the outline.
- **Far out** proves little at 54 documents, which fill a fifth of the canvas; it is judged
  again on a folder of several hundred.

## Slices

1. Find, and the way (Rust ways, the pick state, the card).
2. Regions and the light; one step further.
3. What changed, what to ask.
4. Look in the sources; taking back.

## States

| State | What is shown |
|---|---|
| A folder with no relations | Find works; "the way" says the folder joins nothing yet |
| The two ends are the same document | Nothing happens; the pick state stays |
| More than eight ways | The eight shortest, and one line saying there are more |
| A way crosses a relation whose accounts differ | The hop wears the differ mark; the card says so |
| Nothing new since the day | The count is 0 and cannot be pressed |
| 500 documents | Find answers within a frame of typing; regions thin to top-level units far out |
| Reduced motion | No travelling light, no glide: the camera and the lit lines change at once |
| Keyboard only | Find, the way, the walk and the panel's actions are all reachable; the walk's next and previous are buttons |

## Acceptance criteria

1. On a 50-document folder, typing three characters of a title and pressing Enter puts
   that document in view, selected, with its panel open (journey).
2. Ways: the crate answers every shortest way between two documents of a fixture folder,
   in hop order with each link's direction and basis; a folder with two equal ways
   answers both; no way answers the nearest unjoined pair (crate tests with neighbours).
3. The way card's hops, read in order, are the same documents the lit lines join (journey
   reads the frame report).
4. A unit with three documents has an outline that contains each of its documents' marks
   and no mark of a document whose home is another top-level unit (frame report, pure
   test of the outline).
5. New-since on a fixture: the count equals the documents and lines the crate dates on or
   after the day; walking visits each once.
6. Look in the sources sends one request that names the document and the shape file,
   holds every folder value in a data block, and a double press sends one (request tests,
   journey on the stubbed bridge). A real agent run in the installed app is done by the
   lead before the slice is called finished.
7. Used by hand in the installed app on the Korean probe folder: "from me to the claims
   system" answers in one step from Find, and the lead can say the way out loud from the
   card without opening a document.

## Out of scope

A second layout (a grid of power and interest, swimlanes); saving named views; a time
slider that redraws the organization as of a past day; ways weighted by anything but hop
count; code and organization in one graph.

## Risks

- The outline shapes cost per frame: they are computed when the layout changes, drawn
  from a cached path.
- "From me" needs the person's own seat: asked once, kept in the folder's own file, and
  never guessed from a name.
- The agent job is a bet without field evidence; if the owner's use shows it writes
  little, it goes.

## Sources

Titles and years are given in "What already worked elsewhere"; links are in the pull
request that adds this plan.

## Revisions

- 2026-12-05: first draft, after the owner used the Map on a real folder and found it thin
  beside the codebase map. Mockups from the real folder's layout were sent to the owner the
  same day; "What the mockups showed" records what they settled and what is still wrong.
- 2026-12-05: slice 1 built Find and the way. Decided differently or beyond the plan: Find
  matches titles only (a role's holder is not yet matched) and offers no "Add a document
  named …"; the command takes the map's own titles and reads no file. Two links between the
  same pair count as one hop on the stronger basis, so equal ways are counted by documents,
  not multiplied by parallel links. "From me" waits for a later slice. The nearest pair
  with no way is the document nearest each end other than itself (a unit, then a role,
  first among equals), or the end itself when no line meets it; two ends joined beyond six
  hops say so instead of naming a pair. Asking a way closes the panel, since the card is
  the answer; a name in the card reopens one. The card keeps the plan's one row per way but
  writes shared beginnings once and draws each later way as a branch from the document
  it shares, which the mock's dense card showed was needed.
- 2026-12-05: the owner compared the Map with the codebase map and called it flat, with an
  odd top: a page header holding only a title and Add over a plain canvas. The Map takes
  the codebase map's stage instead (`2026-12-05-organization-folder-direction`, "The
  order"): no page header, a full-bleed canvas, tools floating on it, a list with search
  at the top left, and each top-level unit in a pool of its own light with a caption. This
  replaces the outlined regions of "Regions" and moves Find from the header into that
  list; the way, the walk and the rest stand. Slice 1 was built before this and keeps its
  header field until the stage slice moves it.
- 2026-12-05: the layout slice. The Map is laid out by unit in Rust (`map-layout`'s
  `unit_layout.rs`) in place of the clustered layout, and the answer gains a title side per
  document and a `unit` object (parent, subtree counts by type, differ, not-known and
  past-due counts) on each unit. Decided beyond the plan: `home` keeps the rule the map
  already sent (the first standing holder), so no existing field changes meaning; a held
  document keeps its slot in the fresh layout instead of leaving its column, because a
  re-read holds every shown document and a closing column would move the fresh slots of
  its shown neighbours; the fresh layout is moved onto the held documents by the median
  offset and only free documents give way; units part of each other in a circle lose the
  least slug's `part_of` for the layout; two linked documents with no home already form a
  loose group; and the placement adds a small pull toward the picture's centre so groups
  with no lines still gather, and a cost for a picture narrower than 1.6 times its
  height (the stage is a landscape window). A title's room is estimated from its
  characters (wide from U+1100, narrow otherwise), so a run of wide Latin letters can
  overrun it.
- 2026-12-05: the layout's second round. The real folder's 50 documents came out 3,896 by
  836, a strip four and a half times as wide as high. A fixture of that shape (English,
  generic names of the same lengths) is now a second golden, and the tests hold its
  picture inside 1,800 by 1,100 and every fixture's between 1.2 and 2.2 times as wide as
  high (200 units: 1.0 to 2.6); it now comes out about 1,700 by 1,080. Families stack into
  bands: a placement is priced by the least 1.6:1 box holding the picture, so growing too
  tall costs as growing too wide does, charged only beyond the room every group needs at
  three-fifths full; spots are offered above and below placed groups, edges aligned, and
  around the eight placed last; after placement each group slides toward the middle. A
  family's row folds past max(1,400, share times the square root of all tiles' area): the
  children that do not fit go, with their own children, to rows under the parent's, so a
  child is never above its parent and never leaves its group, which replaces "a child unit
  sits in its parent's row" for wide families. Both shares 1.6 and 2.0 are placed at three
  fit prices, and the most compact placement wins, a quarter of its mean link length
  counted against it. Tiles are tighter: each row only as high as its own members need,
  the column offset the least at which every spoke clears every nearer mark (checked pair
  by pair), and a unit's caption may pass under a neighbour's outer titles. A column holds
  at most half the members rounded up (two while there are fewer than four). Documents with
  no line line up along the lower or the right edge, whichever keeps the picture smaller.
  The nearest-hub rule still holds everywhere and costs room: a band cannot come down over
  a tall unit until its hubs are farther from that unit's top members than their own hub
  is, so the fixture keeps about 190 instead of 80 under one of its top groups.
- 2026-12-05: the stage slice. The Map has no page header: the canvas has the page, a list
  floats at the top left (one sentence on what the Map is for, Find, then the units as a short
  tree, each pressed to move the camera to it), Add floats at the top right, the zoom tiles at
  the bottom right and the key in one row at the bottom centre, on no ground of its own. The
  camera fits and reveals in the ground the list and the key leave. Each top-level unit's
  family stands in a soft radial pool in one of the four hues above (a flat tint under reduced
  transparency), its name at 21 under its hub over one caption line. Decided beyond the plan:
  the answer gains `family`, each document's top-level unit, so the pools and the faint lines
  between families read the answer instead of walking parents in TypeScript; titles are drawn
  in the box the layout kept at its size times the zoom, so a document's title is not drawn at
  rest below 8 px on screen (a 50-document folder at 1440 by 900 falls under it; units keep
  their names); a caption shows the counts by type when they fit the block the layout kept and
  the total otherwise, because the layout kept room for about "Documents 15 · Differ 2 · Past
  due 1"; lines are quadratic curves routed clear of marks and titles when positions settle,
  never per frame; the way card docks along the top or the bottom (a side dock would cut its
  rows), whichever covers less of the way; opening settles once over the choreography step,
  units before members.
- 2026-12-06: the seats slice, after the owner saw the Map of a folder read from manuals
  before any organization chart: 21 of its 27 roles in no unit left 116 of 176 documents
  with no home, and every connected set of those became one loose group, about 120
  documents in one tile of two sixty-row columns, with all its lines drawn at rest. A
  document with no home now stands with its seat (the role its first home relation names,
  else the work it is `part_of`), named by the app for the layout only, so `home` and every
  screen reading it keep their meaning; a seat others stand with is a loose hub of those
  documents, a hub standing with another hub keeps its own tile, and the documents left
  over keep the connected-set rule with at most twelve members, the rest standing alone.
  The answer gains `group`, the layout's own group per document, and in a folder with more
  than 60 lines between groups those lines rest undrawn: they show for a pressed, hovered
  or focused end, a way, or a pressed unit's documents, and a line whose accounts differ
  stays. Not built: a tile wider than two columns (decision 3); the measured folder's
  largest tile is nine, so two columns hold it.
- 2026-12-06: the seats slice's second round. At rest the seat tiles were anonymous (0 of
  29 seat names on the dense folder at 1440 and 1920): a seat's name now keeps the floor
  the unit names keep, one step quieter (the member hub step), placed after the units'
  names, most members first, and skipped while it would cover a name or mark already
  drawn. Members' titles keep the 8 px rule.
- 2026-12-19: status set to historical. Built: the seats slice shipped 2026-12-06 (ways.rs, find-list.ts, way-card.ts).
