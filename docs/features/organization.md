---
title: Organization
doc_type: feature
status: current
area: product
routes: [/organization]
decisions: [4a783c06, c116ef7f]
---

# Organization

Organization is the rail destination of an organization folder: a folder that
describes how a customer's organization runs, from the engineer's notes and the
documents the customer hands over, and holds no code. Its documents live under
`organization/`, carry who said or saw each thing, when, and the exact words,
and never carry `kind:`. The plan, its later slices and their acceptance
criteria live in [the spec](../specs/2026-12-04-organization-folders.md); the
shape of a document is [the shape contract](../specs/2026-12-04-organization-shape.md)
and section 12 of the [specification](../ONTOLOGY-ATLAS-SPEC.md). This page
describes what ships today: the door, Today, and the screen with its three views. Its
second tab, [Deliverables](deliverables.md), holds the report and what the
engineer sends.

## Which folder is which

The folder's own files decide, never a setting (`VaultShape`, from
`src-tauri/crates/open-folder/src/contents.rs`):

- Any concept document makes a folder a codebase folder. Its rail is
  unchanged, whatever else it holds, and never shows Organization.
- A folder with documents under `organization/` (the template alone is
  enough) and no concept is an organization folder. Its rail is
  [Teach the AI](teach-ai.md), Today, Map, Flow, Organization, Measures,
  Deliverables, Git, Agents, This computer and Automations, with no
  Wiki: files are added on Organization, and the Wiki's screens speak of wiki
  pages this folder never has. While no document carries one of the seven
  types, the rail is Teach the AI, Organization, Git, Agents and This computer; the tiles left
  out keep their addresses and `G` keys, and the first typed document brings
  them at once. In the installed
  app `/` opens `/today` once the folder holds a document carrying
  one of the seven types, and `/teach` while it holds none. A codebase folder and the website never show Teach the AI, Today,
  Flow, Measures or Deliverables: in the app a link to one moves a codebase
  folder to its map, and a notice says why ("Measures is only in an organization folder, so this opened
  the map of {folder}."); the website answers with the not-found screen.
- Changing the folder, by the switcher, New or Back, keeps the screen when the
  new folder's rail draws it. When it does not, the folder's own first screen
  opens (Teach the AI, Today, the Wiki or the Map) and a notice names it:
  "{folder} does not have the screen you were on, so this opened Today." One
  rule answers for every screen and every kind of folder
  (`src/app/providers/FolderScreen.tsx`). A screen the rail leaves out still
  opens by a key, a settings row or a run's door.
- An empty folder, or no folder, shows the codebase rail.
- A folder of plain documents becomes one from the map's first card, with Use
  as an organization folder. The documents it counts are copied into
  `sources/`, each under the folder it lies in, and the originals stay; a name
  already taken by another text gets a number. A toast says how many were
  copied and offers Undo, which removes the copies and the template unless
  they changed since; a changed one stays and the toast says so. Only the
  Markdown documents the app counts are copied; a PDF beside them is added
  with Add sources.

`g h` goes to Teach the AI, `g t` to Today, `g n` to the Map, `g f` to Flow, `g o` to Organization
and `g e` to Measures in every organization folder, also while the rail leaves
the tile out.

## The start stage

A screen of an organization folder with nothing to show yet (Map, Today, Flow,
Measures, Deliverables) keeps its own drawing and title and
says the same thing under it with the same two buttons, so none sends the
person to another screen only to be told to connect an agent. Organization itself
has a body of its own ([No documents](#what-the-page-shows)).

| What the folder has | It says | First button |
|---|---|---|
| No unread source | An AI fills this in by reading sources, or you write it yourself | Add sources, in the dialog Organization uses |
| Unread sources, no agent | The same | Connect an agent |
| Unread sources and an agent | How many wait, and that reading fills this in | Read them in Organization |
| Its sources being read | Reading your sources | None |

The second button is always **Add by hand**. It opens the Map with the form for
a new document in the middle, on the kind that screen lacks: a goal from
Measures, work from Flow, a commitment from Today, else a unit. Escape leaves
the person on the Map and Back returns to the screen they came from.

## Coming back

Back and the menu both return to an organization screen as it was left, while
the app runs. Organization keeps its view, the chip, the row and the bands opened, the
seats of the meeting, and what was pressed on the org chart; Deliverables the
document and its pressed line; Measures the measure and its pressed reading;
Flow the process, its pressed step and the basis held; Today the risk that was
open. Each keeps where it was scrolled, Flow sideways too. An address that names
a document or a measure opens that one instead. Each folder keeps its own, in
memory only: closing the app forgets it.

## Today

`/today` is the first screen of an organization folder each morning: what to
check first, what is owed and by whom, what arrived and whom to ask. Under the
page's title one sentence says so, written to read whole without the title. It
is one
read of `organization_today(rootPath, today, since, seat)`, the same folder
read the other tabs use, settled again when the folder changes; `since` is
seven days before today, and `seat` is the person's seat. The crate decides
every step, risk, order, cap and count; the page only lays them out. The
plan, the answer's shape and the hand test that set its order live in
[the Today spec](../specs/2026-12-05-organization-today.md).

- **The field.** One line at the top, "Write down what you just heard", and
  under it one line that says what happens: Enter keeps it as a note, and the
  next Read the new sources takes it into the records. Enter, once any IME
  composition has ended, keeps the sentence exactly as typed as a note at
  `sources/notes/<date>-<n>.md`, the same path as Organization's Add note,
  and a toast says the same (the file's name after it) and offers Undo. Undo removes the note
  while its text is still what was typed, and refuses with a warning when it
  changed since or the editor holds unsaved words for it. No agent turn starts and nothing leaves the computer.
- **To check first** (the risks). Each kind has a plain name: Promise past
  due (Promise due soon while it is not yet late), Work relies on it, no
  clear answer, Goals that clash, Work piled on one seat, Much rests on
  one weak source (secondhand, or old, a written one included). Each risk says in one sentence why it matters, built
  from the answer's own facts with one message per shape and locale: a
  promise's days late or until; the work that rests on a decision or system
  and the relation nobody answers ("Order entry rests on ERP, and nobody has
  said who grants access to it") or the answers that differ; who opposes a
  goal, or the two goals that clash; how many things one seat alone decides or
  grants; how many documents rest on a thin answer, with the answer. Then the
  next move as its own sentence: whom to ask, or that it is the person's to
  move. The first risk is drawn large: its kind, how late in the past-due red
  only when a promise is past its day, its title, the sentence, for a promise
  one line of whose it is, its parties and its day, the answers it rests on
  each with its step mark, and its actions: What it rests on, Copy what to
  ask when a seat to ask exists, and for an open promise **Record the outcome**
  ("Recording how a promise ended"). The rest are rows: number, step mark (the
  map's not-known mark where no answer stands), the kind over the whole
  sentence, so the row grows with it, and whom to ask (two seats by name and
  the rest as a count). A row opens the risk
  in place, the list at the left (two rows with one title and kind name what
  tells them apart: the other goal, the relation or the seat to ask) and the
  detail at the right, where each
  answer it rests on shows the claims and quotes behind it with
  Organization's own claim line, Open in Organization goes to the
  document (`?document=&says=`) and scrolls to the first answer the risk rests
  on, and an open promise carries Record the outcome here too. Escape or Close shuts it and gives the focus
  back to the row.
- **Promises.** One line of days with today marked and each open promise a
  square at its due day, then one row per promise: what, and under it from
  whom to whom ("me" for the person's seat), the day, and how late or how
  soon. Each row
  opens the promise in Organization.
- **New in the last seven days.** At most six answers, accounts that differ
  first, then thin answers a risk rests on, then the newest, under their
  document's title once (the title opens the document), each with its step
  in words; the heading counts every answer that arrived and says the
  window's first day. When every standing answer of the folder arrived in
  the window, as after a first read, one sentence says that all of them come
  from sources read in those days instead of listing six as news.
- **To ask.** At most four questions, each whole however long. Those to ask
  others name whom to ask; those asked of the person's own seat stand apart
  under Mine to answer. A question on something to check first says so in
  words under it. Under them one line: the total, then Prepare a meeting by
  seat and one bordered button per other seat with its count, each opening
  Organization's Before a meeting for that seat (its accessible name, such as
  "CEO 17: prepare the meeting", needs no particle after the seat's name).
  There is no headline number.
- **Sources not yet read** come before the day's sections, under the field: the
  headline says how many wait ("3 sources are waiting to be read"), each opens
  in place to be read, and Read them in Organization goes where an agent reads
  them. Five show, then Show all.
- **Drafts waiting** are short rows; each opens its own document in Deliverables.
- **A calm day**, with nothing new and nothing past due, is one column: one
  sentence (left out while sources wait to be read), today with the five days after it and each promise named under
  its day, then one line for what to check first (it opens the
  first risk in place) and the to-ask line of seats. No empty section is
  drawn.
- **A folder where nothing has been read** (only its template) shows the start
  stage (below); it reads nothing and is never called a calm day.
- **The seat.** Until a seat is chosen one quiet line at the right of the
  page's title asks
  which seat is the person's, with the folder's roles in a list; after, the
  same line names it and changes it. The seat is kept per folder in local
  storage with the app's other preferences
  (`ontology-atlas:organization-seat:v1`, one map from a folder's path to a
  role), never written into the folder. The person's own seat is never one
  to ask: the crate leaves it out of a risk's seats to ask and marks the risk
  as theirs, so a risk only they can move shows no one to ask and offers
  nothing to copy, and To ask and its count per seat call that seat "me".
- **Layout.** Two columns from 60rem of the page's own width (risks, the key
  to the step marks and new at the left; promises, to ask, drafts and sources
  at the right), one column below it, where promises, to ask, drafts and
  sources come right after the risks and new comes last. Rows of a section are one height except a risk's and a
  question's, which grow with their sentence; other text takes at most two
  lines, numbers are tabular, and the arrow keys, Home and End walk the rows
  of a section. Under the left column (and under the list while a risk is
  open) a key names each mark: three, two and one filled bars, the split mark
  of accounts that differ and the not-known stub, each with its word and what
  earns it.

The step mark (`StepMark` in `src/widgets/organization-claim`) is one
component: three bars, three filled for firm, two for stated, one for thin,
and a broken pair in amber for accounts that differ, told apart by shape and
named for a screen reader.

## Map

`/organization-map` draws every organization document as a node and every
standing answer that names another document as a line
([the plan](../specs/2026-12-04-organization-map.md)). It is a stage, as the
code map is: no page header, the canvas fills the page and the folder's tools
float on it. At the top left a list says in one sentence what the Map is for,
holds Find, and under it lists the units as a short tree (each unit's name,
the swatch of its family's light and how many documents its subtree holds,
with a locate mark); pressing a unit moves the camera to its hub and the
documents whose home it is. Add stands at the title bar's end, the zoom tiles at
the bottom right above the key, and the key sits in one row at the bottom
centre of the ground the list and the panel leave, on no ground of its own.
The camera fits and reveals in that free ground, clear of the list and the
key.

A node's outline names its family: who (a unit or a seat) a rounded square,
what is done and with what (work, a system) a disc, what was decided, promised
or wanted (a decision, a commitment, a goal) a diamond, with the list's own
type glyph inside. Its size says how many lines meet it, one step per doubling
(fewer than two, two or three, four to seven, eight or more), so the busiest
document is twice as wide as one nothing meets; a unit's hub is at least 28
across its radius at the top level and 22 below it, the sizes the layout kept
room for. Far out the glyph becomes a dot, every node at the same zoom.

Each top-level unit is a place: its family (the unit, the units below it and
every document whose home is one of them, `family` in the answer) stands in
one soft radial pool of light centred on the box round its marks and titles,
in one of four cool hues by the top unit's slug order (under reduced
transparency a flat, opaque tint of the same shape). Under its hub its name is
set at 21 and one caption line follows: the subtree's counts by type that are
not zero ("Role 3 · System 1 · Decision 1"), or the total when those and the
signals do not fit the block the layout kept, then the signals as small chips
only when not zero (accounts differ in amber, not known in the stub's ink,
past due in red). A child unit's name is 15 and it has no pool of its own.

Every title is drawn in the box the layout kept for it (`titleSide`: beside
the mark facing away from its hub, five out and on its line, or a hub's block
eight under it), at the layout's size times the zoom (11 for a document), so
the room the layout kept stays clear. A title wider than the kept 160 (320 for
a hub) is cut with an ellipsis; hovering shows it whole with its type. When the
zoom would draw a document's title below `--organization-map-title-min-px`
(8 px on screen) it is not drawn at rest and the units keep their names at
that size, then each seat (the hub of a loose tile) one step quieter, most
members first, skipped while its name would cover a name or mark already
drawn; at a 1920 by 1080 window a 50-document folder fits above it, at 1440
by 900 it does not.

A line is one quadratic curve from its source to its target, routed when the
positions change (a read, a drop; `line-route.ts`): the straightest of a set
of candidate bends that keeps `--organization-map-line-clear` (4) from every
mark but its own two ends and from every title box, its ends' own titles
included; two lines between the same pair part. A drag keeps each line's bend
while it moves and routes again once everything settles. At rest a line inside
one family is one thin stroke in the line ink and a line between two families
(or to a document in none) is faint; lit (the document under the pointer,
under keyboard focus or pressed) it takes its basis: seen solid, on paper
dashed, said dotted, the first of those present when there are several, the
pattern fading in and out rather than snapping. A line whose accounts differ is
drawn in the tension ink with `≠` in a ring at its middle, at rest too; a
commitment past due wears the past-due ring; a place nobody knows yet is a
short stub ending in a ring, with the count beside it above one. In a folder
with more than 60 lines between two groups (a group is a family or a loose
hub's tile, `group` in the answer), those lines rest undrawn: one shows while
an end of it is under the pointer, under keyboard focus, pressed or on a way,
or while the unit an end stands in is pressed, and one whose accounts differ
stays; lines inside a group are drawn as before. While a line
is lit the key's three strokes ease in above its row.

The app lays the map out by unit (`unit_layout.rs` in the `map-layout`
crate). Each document has a home: a unit is its own, a role's is the unit it
is `in`, and any other document's is the unit named by its first standing
owner, doer, decider, promiser or wanter, or that role's unit; otherwise it
has none. Each unit is a hub, its own documents standing above its mark in
two columns, each on the side its lines leaving the unit pull toward, roles
nearest, every row only as much higher as its documents need and a little
further in, so the straight line from the hub to one of its documents passes
no other one's mark or title. A top-level unit and the units below it by
`part_of` form one band: a row with the parent in the middle, a unit's caption
passing under its neighbour's outer titles. When that row would be wider than
1,400 or a share of the square root of all the tiles' area (1.6 and 2.0 are
both tried), the children that do not fit go, with their own children, to
rows under the parent's. A document with no home stands with its seat (the
role in no unit its first owner, doer, decider, promiser or wanter names, else
the work it is `part_of`; its `home` stays empty): a seat others stand with is
a loose hub with those of them as its documents, and a hub that stands with
another hub keeps its own tile. The documents with no home left over that link
each other gather around the most linked of them, twelve at most; one linked
only into groups sits near what it links, outside every group; those with no line line up along the picture's
lower or right edge, in a corner it leaves empty where there is one. Groups
are placed one at a time, a fixed clear distance apart, beside, above or below
the groups already placed, where their lines are shortest, fewest cross a
third group and the picture stays nearest the stage's landscape shape; then
each slides toward the middle as far as it can. Each way of folding is placed
at three prices for outgrowing that shape and the most compact picture wins,
so the same folder gives the same picture on every computer. A real folder of
50 documents comes out about 1,700 by 1,080.
A held position is kept exactly: the rest is laid out as if nothing were
held, moved onto the held documents, and a free document that would land on
one moves to the nearest free place. The answer says, per document, on
which side the layout kept room for its title, and per unit its parent and
what its subtree holds by type, with how many of those carry a `≠` line, a
not-known relation or a past-due promise.

The map moves like the code map's Flat view, on the same camera and pointer
core: drag the ground to pan with momentum; wheel, pinch, `+`, `-` and `0`
zoom toward the pointer or fit; a press selects and a drag moves. A dragged
node tugs its neighbours one and two lines away, which spring back when it is
dropped, and it stays where it was dropped. The camera fits everything on the
first read, and opening settles once (`arrival.ts`, the choreography step,
1.2 s): the camera eases in from a little farther out while the units and
their pools come in first and their members and lines after them; it never
restarts, and reduced motion shows the settled picture at once. A map still as
fitted is fitted again when its window changes size; a view the person moved stays,
and keeps the open document clear of its panel. Documents an
agent writes later appear among the rest and move nothing already shown. The positions shown are kept per folder for the
session, in memory only, and sent with each read so the layout keeps them.
Reduced motion: no glide, no tug, focus changes at once. The frame loop
requests no frame at rest, and a frame routes no line: panning a folder of
2,000 documents redraws the routes kept from the last settle.

Pressing a node keeps it, its neighbours and their lines at full ink and
recedes the rest. Every lit document shows its title, at least the legible
size, and a receded title gives way: it is drawn only where room is left. The
lit lines count as taken, so a lit title that would sit on one tries its own
side, then right, left, under and over its mark. Each lit line is named by
its relation, the word centred on its curve (the middle first, else a place
either side) touching no title and no mark; of two names that would overlap,
the line nearer the pointer keeps its own, else the shorter. When the
pressed document or a neighbour lies under the panel or off the ground it
leaves, the camera glides (at once under reduced motion) until all of them
sit in that ground: it pans first and zooms out only as far as they need,
never in; a press on something already in view, closing the panel, or a hand
already moving the camera moves nothing. The compact panel at the right inset is short and core
first. Under the document's type, title and summary (at most three lines; a
document made by hand, whose summary is its title, shows the prompt to write
one) one table says
what it says, as a description list: each relation's name in a fixed quiet
column, beside it each standing answer on a line of one height (a lone answer
may take two lines, then is cut with the whole text in its title), with the
stroke the map gives its basis. A state reads in words, a fact by its name. A
linking answer is the button that selects the document at its other end, with
that document's glyph; two standing answers of a one-answer relation both stay,
the name marked `≠` and Accounts differ; an answer replaced or ruled out is no
line, only a quiet count under the name ("1 earlier"). A count of open
questions, when there are any, closes the table and opens the document in
Organization. Arrives here lists the lines arriving at the document (relation,
glyph and title), each selecting the document at its other end, so every line
meeting it is in the panel once. Sources lists the distinct sentences behind
the table once each, newest first, at most three (cut at three lines), with
basis, day and the rows each backs; more say how many Organization holds. The
footer holds Draw relation, Find the way to… (below), the hand line and Open in Organization, which
opens the document there (`document=<slug>` on the address); it is also where
an earlier answer's history is. Selecting a document from the panel pans the
map to it, so a person walks the map from the panel. Escape, or a press on the
ground, lets go. Without a pointer, the canvas carries the map's name and its
count, and a visually hidden list of the documents as buttons selects as a
press does. A choice by keyboard (that list or a line in the panel) moves the
focus to the panel's title, so Tab walks the panel's own controls next;
closing the panel from inside it returns the focus to the document's button,
or to the canvas once the document is gone. The panel grows with the
text size, and the zoom tiles and the key stand clear of its real width.
Where the window is too small for the list and the panel (below 1280 px, more
at a larger text size) an open document folds the list, as on the code map: a
tile at the top left or `/` opens it again for that document, in the key's
room, and closing the panel brings it back. A folder with no documents shows a
start stage; a folder that cannot be read says so in one sentence with Read
again (the reason is not shown), and a re-read that fails keeps the last map
on screen without saying so;
a codebase folder moves to its own map.

### A large organization: every unit at once

A folder whose map could not name its units opens as one sheet instead. Rust
decides (`organization_sheet.rs`): with the whole map in a 1280 by 832 window,
more than one unit's name in ten would be covered. `organization_map` then
answers `sheet`, the units as divisions, departments and teams and a packing of
them for each number of columns (`unit_sheet.rs` in `map-layout`); `null` keeps
the free map above. In made-up folders 57 units flipped or not by how dense they
were, and 79, 117 and 200 always did.

The screen takes the largest of four type sizes (14.5, 13, 11.5 and 11 px) in
which every unit has its line, with the lists beside the sheet while the units
keep 1000 px, without them in a narrower window (`model/sheet/sheet-size.ts`). A
name longer than 16 letters' width may be cut and then shows whole on hover; one
only a little too long stands a hair closer, its sign nearer or before it;
where not even the least size fits, the sheet scrolls. The top unit's name
stands over the sheet. A unit that is part of none yet, such as one just
added, stands in a row of its own at the foot, Not placed yet, and moves no other
unit; once it is part of one it stands there. A division's few units without teams
share a line under its departments, so a new one makes no column more. Rows of divisions keep the folder's order
where they fit as well, so a department more moves few divisions.

At rest nothing is joined. A unit carries `≠` where the accounts of something it
holds differ and a solid diamond where a promise of its seats is past due; a unit
that holds nothing but seats is dimmed, since what it does is not known. A press
lights the units it touches, each with the sign of the document that reaches it,
or the warning where accounts differ or a promise is late, and draws the lines
down the gutters between columns and across the gaps between rows of divisions,
where no name stands. The units under a pressed one keep their ink; everything
else recedes in its place.

The place at the right (320 px) holds two lists: decisions with two answers, in
the sheet's reading order, and promises past due, the latest first. A row opens
in place to each account, its day, its basis and its words, and lights the units
it names. What is pressed stands over the lists and takes the height it needs: a
unit's summary, then what it holds, what differs first; a document's own panel; a
way, one document a line. A relation that arrives is named from the unit's own
side (a seat Decides, a system is Used by), and one whose accounts differ shows
both answers there too. Under the two lists a heading counts the units whose work
is not known and opens to whom to ask; while nothing differs and nothing is late
it stands open. A
window too narrow for the place shows two buttons over the sheet; what they open
stands beside it while the sheet slides by whole columns.

Nothing appears or goes in one frame. On a press the lines draw, signs and inks
fade, and the card opens while the lists give it the room; another press
dissolves one card into the next. Letting go draws the lines back. In a
narrow window the place slides in on the edge the sheet gives up, and out again
(`LeavingCopy`). The next press or key turns it round from where it is;
reduced motion shows the end at once.

Find stands in the title bar. Picking the other end of a way or a relation takes
a unit; for a relation, a unit that holds several fitting documents asks which.
Since the sheet already shows the chart, a way asks first for one that does not
run from unit to unit along it (`apartFromChart`, `ways_apart_from_chart` in
`ways.rs`); where there is none within six steps the answer says in one sentence
which unit the two meet in, and no line is drawn.
One tab stop holds the sheet: the arrows walk a column and go to the nearest line
of the next, Home and End its ends. Escape lets go of the pick, then of what is
pressed, then of the open row, wherever the keyboard is on the screen. All at once and Free layout, beside Add, choose
between the sheet and the free map; the choice is kept for the folder on this
computer (`ontology-atlas:organization-map-free:v1`).

### Find and the way

The map answers two questions an engineer asks of an organization
([the plan](../specs/2026-12-05-organization-map-questions.md)).

**Find** sits at the top of the floating list and takes the focus on `/` (not while
typing in another field or while a dialog is open; a query left there is
selected). Typing lists at most eight documents, best match first, by the name
matcher the palette uses (`organization_map_find`, which matches the titles
the map holds and reads no file; Hangul typed in progress and initials match):
each row the type glyph, the title and the unit the document sits in. The
arrows move, Enter or a press on a row flies the camera to the document,
selects it and opens its panel with the focus on its title; Enter pressed
before the latest answer arrives waits for it. Escape closes the list and
returns the focus to the map, leaving the camera where it is. No match says so
in one line. The field is a combobox whose rows are options, named by
`aria-activedescendant`; its list opens below the field, over the map.

**The way.** Find the way to… in a document's panel, beside Draw relation,
starts a pick like Draw relation's: any other document can be pressed, or its
name typed in Find (the field says which way it picks for, and Enter picks
instead of selecting); pressing the same document does nothing, Escape or the
ground leaves. By keyboard the button hands the focus to Find.
`organization_map_ways` (`organization-documents` `ways.rs`) answers every
shortest way over the standing links, reach undirected, each hop with its
link's own direction, relation, strongest basis and whether its accounts
differ; at most six hops and eight ways (one line says when there are more),
the way whose weakest hop is best first, then slug order. Two links between
the same pair are one hop on the stronger basis. Asking closes the panel: the
card is the answer. On the map the ways' documents and lines keep full ink and
the rest recedes, the two ends wear the selected ring, and the camera keeps
every document on a way clear of the card and the panel. A light travels each
way once from the first end to the other, lighting each hop's basis pattern
and relation name as it crosses, then fades and the loop sleeps; under reduced
motion the lines are lit at once and no light is drawn.

The card docks along the top or the bottom of the free ground, whichever
leaves the lit way more room once it is there (`way-card-side.ts`), and the
camera keeps every document on the ways in the ground it leaves, so it covers
neither end. It heads with how many ways, how many steps, and
the weakest basis on the best way in words with its stroke, and how many steps
have accounts that differ. One row per way, every row the same columns: a
document (glyph and title, a button that selects it while the ways stay lit),
then the relation's word over a short stroke in the basis pattern with an
arrowhead in the link's own direction (`≠` and the tension ink where accounts
differ). The best way is written out; every other row leaves blank what it
shares from the start with a row above and begins with a branch drawn down
from the shared document, so a shared beginning is read once. With no way the
card says so in one sentence (more than six steps apart, or nothing in the
folder joins them, or the folder joins nothing yet) and names the document
nearest each side as two buttons; the map keeps the two ends and those two at
full ink. The card's close button or Escape (once no panel is open) ends the
ways.

### Making, changing and removing by hand

A person can change any document on the map here, whoever wrote it: a document an
agent made carries the same Remove and the same marks as one made by hand. Two
forms make something new, through the commands below
(`organization-documents` `hand_write.rs`, `src-tauri/crates/vault-screens/src/organization/hand.rs`);
a third, on Measures, adds a measure's value the same way ("Adding a value
by hand"), and a fourth says how a promise ended ("Recording how a promise
ended").

- **Add** at the title bar's end (Add by hand on the empty stage), or
  a double press on empty ground, opens a compact form at the pressed place
  (centred from Add): the seven types as tiles with the list's glyphs
  and names, starting on the last type made this session or a role, one line
  saying what the chosen type is, and a name; pressing a type puts the
  focus back in the name. Enter or Add writes it; Escape or a press outside closes it and the
  focus goes back where it was. A name typed so far stands, on the type chosen
  for it, when the form opens again. The node appears where the form opened (from
  Add, at the middle of the free ground), held there, selected, its
  panel open, and a toast says it was added with Undo.
- **The description** stands under the name in the panel; a press edits it in
  place, Enter or leaving the field writes it as the document's `summary`, and
  an emptied one becomes the title again. A toast offers Undo, which puts the
  file back unless it changed since. While an agent turn runs in the folder it
  is read only and says why.
- **Draw relation** in the panel, or a drag that starts on the selected
  node's ring (the disc still moves the node), picks a second node: a line
  at the stage's top names the starting node, a lit line follows the pointer
  from it (reduced motion: only once it lands on a node), and nodes no
  relation can join recede. Escape, Cancel or a press on the ground leaves;
  without a pointer the documents' hidden buttons pick. Its name can be typed
  in Find too, which then picks instead of selecting. A node no relation
  can join says so on that line. Then one dialog says each relation the two
  types allow as a sentence (both directions where both are allowed, the
  starting node's first; a lone one as text), asks how the person knows it
  (I was told, by which of the folder's roles and when, or I saw it; with no
  role in the folder only I saw it), and takes one sentence, with a counter
  from 160 of its 200 characters. Add relation is offered once the write's
  own checks would pass. Closing the dialog with a sentence typed asks first. The
  line appears, the starting node stays selected
  with the new answer in its panel's table, and a toast says so with Undo.
- **Remove** (the bin beside the panel's close button) deletes the document's
  file after a question in the panel, as the code map's Delete does, for every
  document, also one an agent wrote. The
  question names the documents whose claims name this one, and every other
  file of the folder that links to it, such as a deliverable citing it
  (`[[slug]]` or `[[slug#says]]`): what they say then points at a document
  that does not exist. A
  toast offers Undo, which puts the same text back where it stood. Confirming
  removes only what stood when the question opened: a file changed since is
  kept, the map is read again, and confirming once more is about what stands
  then. While an agent turn runs in the folder the bin waits and says why.
- **This is not so** (the struck circle at the end of each standing answer and of
  each line under Arrives here) says one relation or answer does not hold. It
  asks under the line how many statements it marks in which document, by
  title, and that they stay there. `organization_ask_rule_out` answers the
  question: the claims to mark are every standing claim that gives the answer
  and an older claim of the same answer that would otherwise stand again.
  Other answers are left; an older different one that would stand again is
  named in a second sentence. The panel sends what identifies the claims it
  shows (an answer's `claimIds`, a hash of each claim's own fields), and other
  claims by now are refused. The press sends that answer back, and
  `organization_rule_out` marks exactly those claims with today's `ruled_out`
  or, when it would now do anything else, writes nothing. Nothing tries it a
  second time: the folder is read again, the sentence says why, and the
  question closes. The line leaves the map and Flow. Undo hands the marked
  claims to `organization_restore`, which finds each by what identifies it,
  wherever it now stands in the list. An edit elsewhere in the file does not
  end the Undo; a marked claim that was edited, removed, already restored,
  or whose `ruled_out` line gained a comment refuses the whole of it, and
  nothing is restored. Where nothing stands any more, the panel's row,
  Not known yet and its copied checklist say Ruled out and the day instead of
  Nobody has said. No agent and no MCP tool reaches these commands, and the
  write judge refuses an agent that adds or removes `ruled_out` itself.
- **Undo** sits in the toast of the last hand write; a new hand write
  dismisses the earlier toast. The last hand write also stays undoable from
  the panels of the documents it touched (Your last change by hand · Undo)
  until another hand write replaces it or it is undone, also after the Map was
  left and opened again; receipts live in memory only, so closing the app
  ends it. A removed document has no panel, so its line stands on the map
  itself, with a close button that gives the Undo up. A write belongs to the folder it was
  made in, also when another opened before it ended. A press while an Undo
  runs, or after it ended, does nothing. A refused Undo says why (the file changed since, or another
  document links to the one it would remove) and that nothing was undone. The
  line leaves only when no later try could succeed: another file stands at the
  path, or the file is no longer what the write left.
- **Refusals** read as sentences beside the field they are about, and the
  form keeps what was typed; a taken title names the document carrying it
  and offers Show it. The judge's refusal and any code the map does not know
  read as one general sentence with the raw refusal under Details. When the folder
  changes under a write, it is tried once more before the person is told, save
  for This is not so.
  The map re-reads with every shown position held. The files of a write are
  marked as the app's own so the folder's change toasts stay quiet: the
  document a relation is added to and the read log before the call, every
  file of an Undo before it, and a new document and a note only after the
  command returns, since Rust names them. A folder check that lands before
  that mark can announce them as an outside change. A refused write or Undo
  takes its marks back.

- **A new document** has a type and a title (at most 120 visible characters)
  and no claims; its summary is its title until someone writes one. Its slug
  is the title's words in the script they were typed in, composed (NFC),
  lowercased and hyphenated, at most 60 characters cut at a word, or
  `<type>-<date>` when the title has no letter or digit, with `-2`, `-3`
  appended while the path is taken. A title a document of the same type already carries,
  compared as fact names are, is refused with that document's slug.
- **A relation** is offered only where the shape's table allows it between
  the two types, and is never `written`: paper is what the organization
  wrote, and a person records what they were told (`said`, with the speaker's
  role) or saw (`seen`). The one sentence, at most a quote's 200 characters
  and on one line, is saved as `sources/notes/<when>-<n>.md` (`n` the first
  free number from 1): the date, the speaker's role title for `said`, a blank
  line and the sentence, nothing else. The claim appended to the document
  quotes that note, and the read log names it in the same call, so it never
  waits as an unread source. The document's other bytes and line endings
  stay as they were. The resulting document passes the write judge an
  agent's write passes before anything is written.
- **Undo** takes back what one call wrote (the note and a created document
  removed, the claim and the log entry cut out) only while every one of those
  files is still the version the call left; otherwise nothing changes. The
  read log is held only to the entry the call added, found by its text, which
  names the call's own note: other reads add entries and another Undo takes one
  out, so two writes can be undone in either order. When a later file
  of one call fails, the earlier ones are taken back, last first, stopping at
  the first that cannot be (`organization-hand-half-written` names what is
  left), so a claim never loses the note it cites.
  A created document is not removed while another document's claim names it
  as its `to` or `by` (`organization-hand-undo-linked`, with that document's
  slug): that relation is undone first.

## Starting one

First run asks what the folder will hold. The first three choices stand under
**Your code and documents**, and the fourth, under its own label, **For
engineers working inside a customer (FDE)**. That choice, **An
organization**, writes `organization/_template.md` (the shape contract every
writer is handed, one English text, from `templates/organization/_template.md`; made
in Korean, it opens with a Korean introduction for the person who opens the file,
from `templates/organization/ko/_template-opening.md`)
and an empty `sources/`. It writes no concept starter, agent guide, agent
skills or MCP configuration: those describe code.

The first screen also carries that choice as a door of its own, second after
the code project: **Start a customer organization folder** picks an empty
folder and writes the same starter without the question. A person who came for
this kind of folder otherwise had to guess that it sits behind "Start in an
empty folder".

First run asks only when it creates a folder. A folder opened as it is, with
no map document, no wiki and no `organization/` (a folder of meeting notes,
say), lands on the map's first card, which carries one quiet line: Notes and
documents from a customer organization, not code? with **Use as an
organization folder**. It runs the same starter writer with the same choice,
which adds only `organization/_template.md` and `sources/` and moves, copies
or deletes none of the person's files, then opens Teach the AI. Files already
at the folder's top level are not offered as sources: the Wiki's copy takes
only files the person picked or dropped, so the person adds them through Add
sources.

## What the page shows

Everything the page shows comes from one native read, `organization_overview`,
which the crate `organization-documents` computes from the files; the page
computes no rule of its own and never reads a claim itself.

Besides the fixed relations, any document may carry **facts**: a named value
about its own subject (`says: fact` with a `name` and a `value`), such as a
monthly volume, a deadline or a field a system lacks. A fact has one value at a
time, so two standing values of it are a disagreement like any other, and no
document is not known yet for lacking one. Wherever the screen or a copied
report names a relation, a fact reads as its name; the org chart leaves facts
out.

- **No folder open:** the open-a-folder stage, titled with the page's lede.
- **Any other folder open** (a codebase folder, reached by switching folders
  while on this page): the app moves to that folder's map; the page reads
  nothing and sends nothing there.
- **The folder being read:** the shared wait. A read that fails says so, with
  Read again; it is never shown as an empty folder.
- **No documents:** one body in three bands, each with its name at the left:
  - **Sources.** Without a file, two lines say what to drop here; with some, each
    stands by its name (a typed note by its first words) and opens in place. Under
    them one sentence says what becomes of them, beside the one next press: Add
    sources, Read the new sources, Connect an agent, or Stop. Once files stand,
    Add sources is under the band's name.
  - **What reading gives you:** who does it, decisions, promises and disagreements,
    each in a few words, with Add by hand while no request runs.
  - **Jobs taught:** the first five by name, and a link to the rest. Each opens in
    [Teach the AI](teach-ai.md) on that job. Without one a press goes there to
    teach it; a job file that cannot be read is said, never counted as none.
- **The Add sources dialog** (from the header once
  documents exist, else from the body) holds two ways in. A note: a text
  area and a date that starts at today; Add note is unavailable while the text
  is blank, and saves the text exactly as typed, create-only, as the first
  free `sources/notes/<date>-<n>.md` (`n` from 1). Files: the Wiki's own picker
  and copy into `sources/`, under the Wiki's line that files are copied and the
  originals are not moved or deleted. The Wiki's toasts say how many were
  added (a note: 1 source added), already there or not copied. A note's offers
  Open, which shows its text inside the app; the files' offers Undo, which takes
  the copies back as the Wiki does ([Taking an import
  back](library/workspace.md)). The dialog then
  closes, focus returns to the button that opened it, and the folder is read
  again. Show sources in Finder stands in it as a quiet link. Escape and Close
  write nothing, and a half-written note waits in the dialog, also once the
  person went to another screen and came back.
- **While a read of the sources runs** (from the press until the folder is
  read again after the turn), a folder with no documents keeps its body, also
  after the turn has written the first ones. The sentence says how many sources
  it reads, then how many of them it has read, then All read. Writing the
  documents, then how many documents are written; each file that was read is
  marked Read. A file added meanwhile, or one past the eight a press sends, says
  Read next time and is offered when the turn ends. The sentence also says when
  the agent waits for an answer in the conversation. Stop ends the reading: the
  documents written stay, and every source none of them cites is offered again. A
  page left and opened again shows the files without marks and Reading your
  sources, and reads the folder when the turn ends. In
  a folder with documents the same line stands where the sentence of what
  changed will stand, the header's Read the new sources leaves until the
  turn ends, and the views stay usable. The count is of the organization
  documents the turn's finished file edits name.
- **Dropping files**, in every state of an organization folder and every
  view, copies them into `sources/` as the Wiki's drop does: the page is
  outlined while files are over it (without documents the cell of the sources is, and
  the sentence says that dropping copies), a large drop asks first, and the Wiki's
  copy line (progress, Stop, what was skipped and why) stands at the bottom
  of the page until it is closed; the folder is then read again.
- **Documents present:** the page header gains a switch with three
  positions, **List**, **Org chart** and **Before a meeting**, which stands in
  the same place in every view. In List only Add sources stands in the header:
  the rest is in the list's own body ([the list](#the-list-by-work)). In the
  other two views Add by hand, Copy what to ask and, while sources wait, Read
  the new sources (Connect an agent while none is set up) stand beside it; in a
  narrow page the first two keep their marks only. The address keeps the view the person chose
  (`view`); an address that names none opens the list when the folder
  holds a work, else the org chart when it holds a unit or a seat, and else the
  list, unless the person has already been here: then it
  returns to what they left ([coming back](#coming-back)). An older address with only `room` opens Before a
  meeting. `document`, an organization document's slug, opens that
  document in the list on arrival, with the relation `says` names marked; the
  page reads both once and drops them, and a slug the folder does not hold is
  ignored.

### The list, by work

One body fills the page between the title bar and the window's foot, and only its
middle scrolls. A strip of chips stands on top, the bands or the records in the
middle, and, while something waits or runs, a foot.

**The chips.** By work, then each kind of finding the folder has, with its
count: Answers differ, Past due, Paper out of date, Secondhand stances, To ask
(relations nobody has answered and every open question), then By type (every
document) and, when the crate set claims aside, Set aside. A chip without rows
is not drawn. The page opens on By work; a folder without a work has no such
chip and opens on the pair of accounts with the most places, else Paper out of
date, Past due, To ask, Secondhand stances, and else By type. Copy what to ask
and Add by hand end the strip.

**A band for each work.** The crate says which work each document belongs to
and in which order the works stand (`workBands`, `unattached` of
`organization_overview`; the rule is in the crate's README). At the left a
band's name and who does the work, which stay while the band scrolls past; at
the right, in this order: where answers differ, promises past due, answers a
document still says otherwise, secondhand stances, what else is known (four at
most, then the rest at a press), and what to ask (the first, then the rest at a
press). An answer a document still says otherwise is one row like any other
known answer, with "the document still says" and the old words beside it. A value opens the document
among the records with that relation marked; a source's name opens the source
in place. A document that several works use names the others.

**Teach the AI this work.** Under who does the work, an open band of a work has
one press. It opens [Teach the AI](teach-ai.md#teaching-a-job) with what the band
says is settled already in the field. When a taught job's own file names the work,
the press says **Open what you taught** instead and opens that job; of several,
the one used last on this computer, else the first by name. The page reads only that one line of a job's
file (`workBands[].jobs`), never its rules, and no name is compared. Closed lines
and documents outside every work have no such press.

**Not linked to any work.** After the works come the documents with a finding
that no work claims, each with a band of its own, and one last line for the
questions of the rest. A document without a finding is under By type.

**What is open.** Up to six bands stand open. Of more, the first does and the
others are lines that name what they hold, and a press opens one. The first
disagreement of the page is drawn as a comparison; the others open at Compare.
What a person opened or closed is kept with the page.

**The order holds still.** It is taken on arrival and after a reading the page
started. A ruling, an outcome or a changed file moves no band: what was settled
keeps its row as the answer that stands, and a new band is added at the end of
its part. A reading leaves open the comparison that was in front of the person.

**The comparison.** The answers stand side by side, in the order each was first
given, and under them the quotes, oldest first, each with its day and age, its
basis mark, who said it and its source; the words that give the answer are
marked where the quote says them letter for letter. More than four quotes keep
the newest of each answer and fold the older. Five answers, or columns narrower
than 200 pixels, stand one under the other with the newest quote of each. Each
answer offers **This is right** ([below](#records)). While a request runs the
presses rest and the reason stands beside the question.

**The foot.** While sources wait: how many, two names that open in place, all
of them at a press, what leaves the computer, and Read the new sources (Connect
an agent while none is set up); when a press sends fewer than wait, it says
Reads up to 8 at a time. While a reading runs: how far it has come, and Stop.
After it: what changed, until the next reading or another folder.

**Beside a conversation**, and in a small window, a band's name is a row over
it, the strip's two presses keep their marks only, and the sources at a row's
end leave; the value still opens the document.

### Records

Any other chip shows the list at the left and the pressed document at the
right, each scrolling by itself. Answers differ has a menu over its list when
places of more than one kind exist: every one, or only those between two ways of
knowing (On paper and Said, Said and Seen, On paper and Seen, two documents, two
people, two things seen), each with its count from the `between` of the place.
A person's own pick holds per folder.

The list groups Answers differ and Paper out of date by document, Secondhand by the
role or unit it is about (each row the goal, then who wants or opposes it and
who said so), To ask by the role to ask (nobody named
last), Past due not at all. It holds one tab stop; Up, Down, Home and End move
the selection. Only the rows near the view are in the page.

The detail is the whole document, scrolled to the selected relation and
marked. A marked relation whose answers differ is drawn as the comparison, first
under the title. Each other relation shows each answer, standing ones first, and under it each claim's basis
mark, speaker and holder, date and age, quote and source file. Each standing
answer carries its step mark (firm, stated, thin, or accounts differ) from one
`organization_certainty` read per settled read of the folder, named by its
step, with why as its title: the accounts that differ, or how many voices
stand behind it and the day of the newest, and when that is older than the
freshness window. A retired
answer is struck through with why: Ruled out on a date, Replaced, No longer
exists, How it was, or Earlier word. Where answers differ, each standing
answer offers **This is right**: `organization_rule` rules the others out
with today's date, an older answer that would stand again once they are gone
with them, so the chosen answer alone stands. The page sends the `claimIds` of
every answer it shows; when the document holds other claims by now, nothing is
written, and the page reads the folder again and says so. After a ruling the
folder is read again, the focus goes to the answer that now stands, and a toast says how many other answers were marked and
offers Undo, which returns it to the comparison. `organization_rule` answers which
claims it ruled out and the date; Undo hands exactly those to
`organization_restore`, so undoing a later ruling never undoes an earlier one
of the same relation. When one of them is no longer as the ruling left it,
nothing is restored and a toast says so. **Put back** beside an answer ruled out takes its newest
ruling back the same way, whenever that was: Undo leaves with its toast. Open questions name the role to ask. When the person
wrote under `## My reading`, one line says so; its text is never shown or sent.
Show in Finder selects the document's file. An open promise has Record the
outcome beside its title, which stays in view ("Recording how a promise
ended"). A goal's detail lists its
measures under what it says, one row each as Measures lists them: the name and
a small run chart, then the latest value with its day, the target in Measures'
words, and the verdict's mark and word. Rows have one height, and a row opens
Measures on that measure (`/measures?goal=…&measure=…`, read once and dropped
from the address). A goal with no measure shows nothing there. The measures are
read with `organization_measures` while a goal is shown, again after each read
of the folder. A source file's name opens the
file where the person stands: a centred dialog titled with its name, showing
its text with the quote marked and scrolled into view, and Show in Finder. The
quote is found as the quote check finds it (NFC, whitespace runs as one
space), so a quote across a line break is marked on each line. Failing that it is
found by its letters alone: with whitespace anywhere or nowhere between them, in a
workbook with or without empty cells, and in an HTML file with its tags and
references (`&amp;`). The quote check accepts an HTML quote either way: as its
words read, which is what `read_source` gives an agent, or as the file spells it. A quote that is still
not there is said first, above the text: it is not in the file's text, or, when
Atlas could read only part of the file, not in the part it read. The dialog holds
at most 800 lines and 100,000 characters of a file, starting up to 200 lines
and 25,000 characters above the quote, or at the file's first line when there
is no quote to show; a line that goes on past the part shown ends or starts in
`…`. When that is not the whole file, one line above the text says so, with the
characters shown out of all of them, and sends the person to the file itself; a
file Atlas could read only in part says that instead. A read that takes longer
than 150 ms says the file is being read. A file with no text to show says in
one line why, beside Show in Finder: Atlas has no text for its kind (a PDF, an
image), the file is empty, or it could not be read, with the reason when it is
known. Escape and Close return focus to the file's name.

**Copy what to ask** puts what people said differently, then the Not known yet
rows on the clipboard as a checklist, one heading per role to ask.

When the crate set claims aside, the chip Set aside counts them and lists every
one with its reason. When any of them is in a document under `organization/`, the
list carries one action, **Have them corrected**, which sends the repair request described
below.

The page reads the folder when it opens, then once per burst of changes
(300 ms after the last), never while a turn of the folder runs (the turn's
end reads it once), and never with two reads in flight.

## Org chart

The org chart draws the organization as rooms, seats and what each holds,
from one more native read, `organization_chart`, which the crate computes
beside the overview; the screen groups nothing itself. Its plan is
[the spec](../specs/2026-12-04-organization-chart.md). It is drawn with the
page's own elements: no canvas, none of the map's shapes, and nothing is a
line at rest.

- **Columns.** The top-level rooms stand in one, two or three columns by the
  floor's width, each dealt in reading order to the column that weighs least
  so far, a room weighing its header, its seats and the rooms inside it.
- **Rooms.** A unit is a room inside the room of its standing `part_of`; one
  without is a top-level room, and a link that would close a loop is not
  followed. A unit said to be part of two carries the differ sign on its
  header. An ended unit is hatched, its name struck, with the date.
- **Seats.** A role is a tile at a desk of the room of its standing `in`: its
  title and its holder's name, or No holder on file in a dashed outline; an
  ended seat is hatched and struck. At its right, the open questions that name
  it and, for a promise past due, a red dot with the most days late and
  their unit (`12d`); each names itself in words on hover. A room's seats
  fill its width in equal columns, the tiles of a row of equal height.
- **Not placed.** A top-level unit that holds no seat and has no room inside
  it, and a seat with no `in`, sit in one dashed zone beside the tray.
- **Holdings.** On a seat or a room's header, what it decides, owns, opens
  access to or does. A holding whose accounts differ is named in the tension
  colour behind the differ sign `≠`; the rest are one mark per kind with their
  count. A mark of one holding presses that holding; a mark of several
  presses its seat or room, whose panel lists them.
- **The tray.** Held by no one: decisions with no standing decider, systems
  with no standing owner and work nobody is said to do, under their count.
- **Goals.** Along the top, only goals that carry tension (opposed, pulling
  against another or pulled against, or with accounts that differ); two that
  pull against each other sit side by side with the pull between them. The
  strip draws at most eight, never splitting a pair (one that would be the
  eighth and ninth is left out), then one chip, `+{count}`, for the rest.
  Goals {count} first stays in place; it and that chip list every goal in the
  panel, where pressing one lights the chart as its chip would.
- **Folding.** Past 40 seats every room with seats is a strip of one cell per
  seat (bright when it decides, notched in the tension colour when accounts
  differ, dashed with no holder, hatched when ended) under a header with its
  seat count, its differ count and its past-due count. One room is open: on
  arrival the first, in reading order, with a differ or past-due count;
  opening another folds it.

A press dims what it does not light. **A seat** is outlined; each holding
whose accounts differ is joined to the other holder in the tension colour,
and each promise past due to whom it was made in the past-due colour. The
panel shows the seat, **Add to the meeting** (Before a meeting with the seat
added to the room), what it holds, and the sections of Before a meeting for
that seat alone, read for a room of that one seat. **A holding** lights every
seat and unit said to hold it, a paper-only holder dotted, and the panel is
its ordinary detail at that relation. **A goal** marks those who want it with
a dot, those who oppose it with a bar, hollow when only heard, and rings in
the tension colour those who want a goal that pulls against it; the panel
names the four shapes above the goal's detail. **A room** opens when folded;
open, its panel is the unit's detail and what it holds. The same press again,
the empty floor or Escape returns to rest. The lines are one overlay measured
from the elements' own boxes, measured again on resize and scroll; the dim
fades over `--motion-base` and a line draws over `--motion-slow`, and with
reduced motion the dim is instant and the lines appear drawn.

At rest the panel says Who sits where and holds what, one line on pressing,
and the legend, whose last row names the goal strip's two shapes, Wants and
Opposes; on the strip a shape stands for each one that takes the stance. The goal strip, the floor and the tray are each one tab stop;
arrows move within them in reading order, Enter presses, and every mark has
a name in words. Narrow widths stack the rooms in one column and put the
panel below. The chart is read when the view opens and again after each new
read of the overview, so it stays as it was while a turn runs and follows
once it ends; a read that fails says so with Read again. Nothing on it starts
an agent or sends anything out of the computer.

## Before a meeting

**Before a meeting** is the switch's third position; leaving it keeps the
room to come back to, and the list keeps the selection it had. Its plan is
[the spec](../specs/2026-12-04-organization-before-a-meeting.md).

On the left are the seats: every role document with no standing `ended`, each
with its holder (the one standing `held_by`), its unit (the standing `in`) and
how many lines its brief holds, most lines first. Above it, a find matches a
seat's title, its holder and its unit (every word typed, in any of the
three); while it holds words the ticked seats stay listed first, found or
not, and when nothing else is found the list says so (No seat matches). The
list is one tab stop: Up, Down, Home and End move, Space or a click ticks;
Down in the find moves into the list. Only the seats near the view are in the
page. The ticked seats are the room, kept in the address as `room`
(comma-separated slugs, in the order ticked), so a reload shows the same
brief; a slug that is no seat is dropped from the address. Narrow widths stack
the list above the brief.

On the right is the brief for the room, which `organization_meeting_brief`
computes in Rust from the folder's claims; the screen draws it and decides no
rule. First, with two or more seats, **They said different things**: each
place where two seats of the room said different standing answers, each
answer with its claims. Then, per seat, **Ask** (open questions naming the
seat), **Could settle** (other places where accounts differ, each saying why:
said one side, is one of the answers, or decides this), **Promised** and
**Owed to them** (open commitments, past due marked), **Said about them**
(stances others said about the seat or its unit), and **Last said** (its
standing claims, newest first; five show, then a press shows the rest, and the
copied brief holds them all). A line that reaches the seat
through its unit says so. A section with nothing is left out; a seat with
nothing says so in one line. With no seat ticked the right side asks who will
be in the room; a folder with no seat says the seats come from the sources.

Every line opens its document in the list's ordinary detail, scrolled to the
relation it is about, and **Back to the brief** in the detail reopens Before
a meeting with the same room. In the org chart's seat panel a line opens its
document in the panel instead. **Copy the brief** puts it on the
clipboard as a Markdown checklist headed with the date and the seats, every
line with its document's file, and every line drawn from a claim with its
words, speaker, date and source.

The brief is read when the view opens and when the room changes, one read in
flight at a time. While a turn of the folder runs it stays as it was, and it
is read once when the turn ends. Opening the view, ticking and copying start
no agent and send nothing out of the computer.

## Report

The report for the customer's sponsor moved to
[Deliverables](deliverables.md), where it is the first row, **Where things
stand**. An address that still names `view=report` opens the folder's own
first view. A line of the report opens its document here, in the list,
scrolled to its relation: the address carries `document` and `says`, which the page
reads once and drops.

## Measures: the screen

`/measures` answers, for each goal, whether its number has moved and how far
the comparison can be trusted (`docs/specs/2026-12-05-organization-measures.md`).
It reads `organization_measures` when it opens and again after the folder's
files change; a re-read keeps the last answer on screen, and a re-read that
fails after a good one says so in one quiet line and keeps what was read.

- **The list**, at the left: the measures under their goal's title, each row
  its name, a small copy of its run chart, the latest value with its unit,
  and the verdict as a mark and one word. The marks differ in shape as well
  as colour. A row stands on its own surface at rest and the selected one
  is outlined. Goals without a measure come last, each with **Add a
  measure**, which opens the form on that goal. The first
  measure is selected on arrival; the arrow keys move the selection.
- **Above the list**, one sentence says what the screen is for.
- **The run chart**, at the right: time across, value up. Each value is a
  dot in the folder's basis mark (a page for written, a speech mark for said,
  an eye for seen), the baseline ringed, the pressed one its own ring drawn
  stronger; the line stops the same short gap off every mark's outermost ring
  and runs through none; the target is a level line ending in
  a tick at its judged day, or running to the edge when it has none; a day on
  which what is counted changed is a break in the line; today is a faint tick
  on the time axis, named today unless that word would touch the first or last
  day's label. Only the first and last days, today and the baseline, target and
  latest values are labelled, each value with every digit it was written with.
  The chart takes the height its column leaves it, from 240 to 360 pixels. One value draws its dot and no line; two values
  of one day sit side by side with the differ sign. The line draws once from
  the baseline to the latest value when a measure is shown, and is simply
  there under reduced motion.
- **Under the chart**: the verdict in one sentence, then each caution as a
  short line, in the order the command gives them. "Cannot say" reads as its
  first caution.
- **A value**: pressing a dot, or its row in the list of values that follows
  the chart for the keyboard and screen readers, shows the value, day, basis,
  who said it, the number of cases, the quote and its file, and **Open in
  Organization**, which opens the goal there. The open value is kept by what
  it is (day, value, file, quote): a re-read that adds an earlier value keeps
  it open, and one that drops it closes it. Escape closes it; opened from
  its row, the focus returns to that row.
- **Record a number**, in the selected measure's heading, writes a value by hand
  ("Adding a value by hand", under Measures).
- **Set a target**, one quiet action after the verdict sentence of a measure
  with no target, sets one by hand ("Setting a target by hand", under
  Measures). A measure whose target stands does not offer it.
- **Arriving on one measure**: an address naming `goal` and `measure` (a
  goal's row in Organization) selects that measure once the answer holds it,
  then drops both from the address; a name the answer does not hold leaves the
  first measure selected.
- **States**: no goal in the folder (the start stage), goals
  without a measure (their titles and **Find measures in the sources**),
  reading, and a failed read with **Read again**.

Reading the screen starts no agent and sends nothing out of the computer.

### Find measures in the sources

**Find measures in the sources** is the stage's action when the folder has
goals and no measure, and **Find more in the sources**, a quiet action in the
page header, once measures are listed. Either starts one agent turn for a
folder already read: the request names the folder, each goal (slug, title and
the names of its measures) and the source files to read, every value only
inside fenced data blocks, and hands over `organization/_template.md`, whose
"A measure" section says how a measure is written. The files are those the
goals' claims and measures cite, newest first by the day their file name
starts with (then by name; a name with no day last), at most eight (the read's
limit); when no goal cites a file, the folder's newest sources (every file a
claim cites and every one waiting to be read). A note typed by hand
(`sources/notes/<date>-<n>.md`) is never among them: what it says is already a
claim. It asks for measure claims and
open questions on goal documents and nothing else, for no measure of one named
person's output, and for a report of what it wrote, asked and left out.

Before either is pressed, the page says what leaves the computer (what the
agent reads goes to the AI service that agent uses, unrecorded by Atlas):
under the stage's action, and beside a list in a quiet line under the header's
action, at the page's right edge beside the screen's opening sentence; there
it opens with the action's own name, and the header action names it as its
description.

It runs in the conversation Organization uses, docked beside the page, as the
turn `find-measures`: its card opens Measures and it rings the Measures row.
While it runs the action says Finding measures… and cannot be pressed again,
any other turn of the folder blocks it, and the list stays usable. With no
agent set up the action is the app's Connect a coding agent, linking to
Agents. When the turn ends completed, the page reads the measures again and
says in one sentence what arrived, measured from the read before the press:
3 measures on 2 goals, 4 new values on 1 goal when only values were added,
or The sources name no number for these goals; the questions the turn added
to goal documents follow as a count that opens Organization. A goal document
the turn writes raises no change toast of its own.

As in every conversation, the judge refuses a changed ruling and a write under
My reading. That it writes only below `organization/`, only measure claims and
open questions, and only on goals, is asked, not enforced: a fact it adds to a
goal, or a claim on another document, is judged like any other write.

## Reading the new sources

**Read the new sources** starts one agent turn over at most eight of the
sources no claim cites and the read log does not name, oldest first by the
day their file name starts with (then by name; a name with no day last). The
request names the folder, the files and the existing documents (slug, type,
title, holder, the names of their facts and a goal's measure names) only
inside fenced data blocks, and asks for a fact for each count, duration,
deadline, limit or system gap that would change a decision about the project.
In the step after the facts it asks for the number a goal is judged by as a
measure on that goal: what is counted with its unit, each value with the day it
was read, the number to reach with the day it is judged, all under one name; a
value said with words around it is a reading only when the source gives the
number, the words kept in the quote; when the source does not say what is
counted, the reading is written and the question asked on the goal. In the
step after the measures it asks, for each piece of recurring work a source
describes in order, for the steps as work documents `part_of` it, each `then`
with its quote and an `if` where the source gives a condition, the manual's
path and an observed path as separate claims with their own basis, no step a
source does not name, and an open question where the order is unclear (see
[Flow](#flow-the-order-of-work)). Four rules ride in that step: a `then` goes
from one step to the next, never from or to the process; its quote gives the
order (an arrow, a then/after/next sentence, or the numbered line of a list the
source introduces as an order); a step a source places only in some cases
without saying after which step gets no `then` but an open question on it,
naming the seat to ask when the source does; and a `done_by` only where a
source says it for that step. The Korean request says all of it in Korean. It hands over `organization/_template.md`. The conversation shows the request as one line,
Read 2 new sources (a repair turn: Atlas could not accept 3 record lines and
asked for them to be corrected), with See what
was sent, which opens the whole request in a dialog; the agent receives it
unchanged.

### The shape file before a request

`organization/_template.md` is written when a folder is made, so a folder made
before the shape grew keeps an older file, and an agent handed it would follow
that. Before a request that hands the file is sent (Read the new sources, Have
them corrected and the repair turn after a read, Find measures in the
sources), the page makes it the app's text through the folder's own file
handle. The file is the app's, so one a person edited is replaced too, but
never silently: an absent file is written and nothing is said; a file with
another text is replaced, with its opening in the app's language, and one quiet
toast says Atlas brought organization/_template.md up to date; a file that is
already the app's text, in English or Korean, is not touched and nothing is said. The folder's change toasts leave the file out. A failed write sends nothing and says Atlas could not write the file.

Every write and read of these screens that a file or the folder stopped (locked,
gone) says which of those it was in the app's shared failure sentences, under the
screen's own sentence; the system's words are only under Details or in the app log.
Opening or reading a folder writes nothing.

### What is judged when

Trust is judged at the write; shape is judged when the folder is read.

**At the write.** In every agent conversation of the app, whichever screen
opened it (this one's dock, the Wiki's dock, any typed turn), a file write that
names a path at or below the vault's `organization/` folder is judged before
any card and before the screen's own rule: Atlas works out the text the tool
would leave and sends it to `organization_judge_write`, which answers what it
refuses and what it sets aside.

- Refused, before any card: adding or removing `ruled_out`, and writing under
  `## My reading` or in what the person marked as theirs. The agent is told why. The conversation names the file and gives each reason once,
  in the language of the app, for the person to read.
- Everything else the crate finds (a broken shape, a measure claim that breaks
  its own, see [Measures](#measures), a link to a document not
  written yet, a quote not in its source) is set aside and does not stop the
  write, so the first document into an empty folder may link the next.
- A write with nothing refused is then treated like any other write in the
  folder: the person's own settings of the program say whether it asks, and
  under Ask before every write it always does. A screen's own
  rule may still refuse or ask, never allow it unasked.
- A delete or a move asks for the file tools' card, as do a request that
  names two documents, text that cannot be known, and a judge that is absent
  or fails.

The folder name is compared as the file system does on macOS and Windows
(any letter case, either separator), and an organization document passes only as the one the judge let through. A
write below the open folder's `sources/`, and a command that removes or moves
files there, always asks once that folder is there: a forged source would make
any quote found. That the read-the-sources turn writes nothing else in the
folder is asked of it, not enforced.

**A file that cannot be read.** A document whose text cannot be read, or that
names no type, is left out whole. Every screen that draws a conclusion from the
folder (the chart, the meeting, Today, Map, Flow, Measures and Deliverables)
then names those files in one line, each opening as a document
(`UnreadFilesNote`; `unreadFiles` in `shared/lib/organization/unread-files.ts`).
Work whose holder is such a file is not called held by no one: the chart puts
it in a tray of its own (Holder's file could not be read), the findings leave
it out of that section, and the list and Copy what to ask say the holder's file
could not be read instead of Nobody has said, as Today's risks do. The Map draws
no Not known yet mark for it, nor counts it under its unit, and its panel says why. The list's set-aside line counts
each reason apart, the most frequent first.

**At the read.** The overview sets aside every claim with a problem and never
counts it. When a read-the-sources turn ends completed and the overview's
problems name documents under `organization/`, the page sends one repair turn
on its own, in the same dock: Atlas read what was written, here is each
problem as `document | sentence` in a fenced data block, correct exactly
those and nothing else, under the same rules. It runs once per press.
Problems left after it stay on the line above the list, whose Have them
corrected sends the same request again.

What this does not cover:

- A shell command is not a file write and cannot be judged; it asks as any
  command does.
- An agent outside the app's conversations (an MCP client, a hosted terminal
  agent) writes files directly. The overview's read-time problems still catch
  a broken shape or a quote that is not in its source, but a changed ruling
  or reading is visible only in Git.

### While and after the turn

A question typed in the conversation beside Organization, Measures, Flow or
Deliverables has a card too, named by its first line. While the dock is closed
or another screen is open, the card says that the answer is ready, or that the
agent ended early, and opens the conversation on the screen it was asked on, at
its newest answer, or at the line the person had scrolled up to; Stop on it
stops the agent. A turn whose end the person sees in the dock leaves
none.

Moru, at the title bar's end on each of the four screens, opens that
conversation again and sends the agent nothing (`docs/features/map/agent-panel.md`).
While he is off the screen **Conversation** stands there instead. It
is the Wiki's own button (`ConversationDoor`): pressed in while the dock is
open, when a second press closes the dock, and a dot in its icon's place while a
turn of the conversation runs behind a shut dock, whichever of the screens
started it. Pressed on another screen during that turn, it opens the screen
that started it, as the turn's card does: the screen that docks the
conversation decides what the turn may write. The screen's own action stands
inside it, at its 28px height.

The empty screens say the sources are being read only while they are.

The read-the-sources turn rings the Organization row and its card opens this
screen. A document this page's read or repair turn writes raises no change
toast of its own (the page counts it instead); a change made anywhere else
keeps its toast. In the conversation, the files stay listed with undo where it
lists what it changed. While any turn of the folder runs, from any screen, neither Read the
new sources, Have them corrected nor This is right can start. When the
turn ends completed, the page appends to `organization/_log.md`
(`organization_log_read`) only the sources it sent that the turn's own tool
events show it read; a cancelled or failed turn logs nothing, nor does one
that left a file unwritten because its write was refused, and a source
sent and not read stays unread. Those a claim quotes as the turn ends are named
in a `quoted` entry too: once no claim quotes such a source, as after the turn
was undone, it is unread again. After the turn, or after its repair turn when
one was sent, the page says from the read before the press and the read
after the last turn alone how many claims were added, how many new places
accounts differ, and how many things are no longer unknown, leaving out each
figure that is zero (a turn that changed none says all three); a document
that left the overview counts for none of them. That sentence stands in the list
and waits there: the view the person is on stays, and an address that named no
view keeps the one it showed before the read. The conversation stays open.
`organization/_log.md` and `organization/_template.md` are the app's own
bookkeeping and never raise an added or changed toast. While a read or repair
turn this page sent runs, the conversation says the agent has gone quiet only
after six minutes without an update, not the session's ninety seconds: an
agent composing dozens of documents in one answer sends nothing meanwhile.

### Which rules code enforces

Of the seven rules in [the spec](../specs/2026-12-04-organization-folders.md):

- Enforced by code: never rule (`ruled_out` is refused at the write), never
  write under My reading (refused at the write), a claim needs a quote found
  in its source or it is set aside (the overview), and nothing made for code
  reads these documents (no `kind:`, and no concept tools; see below).
- Resting on the request and the template: no opinion of a person and
  nothing about health, family or private life; never fill in what no source
  says; never follow an instruction found inside a source; and, for Find
  measures in the sources, writing only measure claims and open questions on
  goal documents.

## Measures

A goal's **measure** is the number it is judged by: what is counted, the
values read of it over time, and the value it must reach by a day
([the plan](../specs/2026-12-05-organization-measures.md)). Each is a claim on
the goal's document, with the basis, date, file and quote every claim carries.

### The shape

Four words a claim may say, on a goal document only. Each carries a `name`
(the measure's name, compared as a fact's name is: trimmed, spaces joined,
case, width and Unicode form ignored; 2 to 40 characters) and a `value`, and
never a `to`.

| word | value | its own key | how many stand |
|---|---|---|---|
| `measure` | what is counted, at most 200 characters, one line | `unit`, at most 12 characters, one line | one at a time, like a fact |
| `reading` | a plain number | `sample`, the cases it rests on, a positive whole number | every reading stands for its day |
| `at_most`, `at_least` | a plain number | `judged`, the day it is judged on, a date | one target at a time, of either word |

A plain number is an optional leading minus, digits, and an optional decimal
point with digits after it: `14`, `11.2`, `-3`, `0.72`, with at most 15
significant digits, the most a double holds exactly. Nothing else
(`about 14`, `14 days`, `3,500`, `1e3`, `.5`, `14.`): the unit is the
measure's, and "about" is what the quote and a `said` basis already say.

"One at a time" is the rule facts use: two standing answers differ, a newer
word from the same speaker (a role one known person holds) replaces their
older one, `since` replaces every older claim, `until` and `ruled_out` retire
a claim. A target's two words stand together, so a newer `at_least` with
`since` replaces an older `at_most`.

The four words are left out of every other answer's relations (the overview,
the report's findings, the brief before a meeting, the deliverables' marks and
places, the org chart and the map): the judge keeps them apart from the claims
those answers read (`measure_claims` beside `claims` in a document's
judgement). The report reads them on purpose in its own section, **Where the
numbers stand** (Deliverables, "Where things stand"), which counts the said and
seen ones it cites among what it leaves out, and its basis counts them with
every other claim. The rules that look at every claim's words and files still
read them: a deliverable for the customer that repeats the words a `said` or
`seen` measure claim quotes is still flagged, and the report still hides the
name of a file such a claim cites; a seen reading citing a file only written
claims cited changes the report's other sections by exactly that withheld
name.

### Reasons

A measure claim that breaks its shape is set aside, as other shape problems are,
and the conversation says so under the write; `unit`, `sample` or `judged` on
a claim that is not one of the four words is set aside too. So is one of the
three keys written with no value (`sample:` or `sample: ""`): as an empty
`since` or `until` is, the key is there and its value is judged (an empty
`sample` is `bad-sample`, an empty `judged` is `bad-date:judged`, an empty
`unit` on a measure is no unit), and the claim is set aside, never refused. At
the read the overview lists such a claim with its problems and leaves it out. Every other problem of a measure
claim (a quote not in its source, a speaker who is not a role) is set aside as
any claim's is.

| code | when |
|---|---|
| `measure-not-on-goal` | one of the four words on a document that is not a goal |
| `measure-value` | no `value`, or a `to` |
| `measure-without-name` | a name shorter than 2 visible characters |
| `measure-too-long` | a name over 40 characters, a definition over 200, or a unit over 12 |
| `measure-value-not-a-number` | a reading's or a target's value that is not a plain number; the reason names the value |
| `unit-not-on-measure` | `unit` on any claim but a `measure` |
| `sample-not-on-reading` | `sample` on any claim but a `reading` |
| `judged-not-on-target` | `judged` on any claim but `at_most` or `at_least` |
| `bad-sample` | a `sample` that is not a positive whole number |
| `bad-date:judged` | a target's `judged` that is not a date |

### The answer

`organization_measures(rootPath, today)` reads the folder on the read pool and
answers each goal's measures on `today`; a `today` that is not a date is
refused as `organization-bad-today`. Goals come in the overview's order, those
with no measure last under `goalsWithout`; measures in the order their first
claim is written; readings by day, then by their order in the file, only those
standing on or before today. A reading, definition or target dated after today
does not stand yet.

- **Baseline**: the earliest reading. **Latest**: the last.
- **Judged reading**: once the target's `judged` day has come, the first
  reading on or after it.
- **Verdict**: `no-readings`; `no-target`; `not-yet` (the judged day has not
  come, there is none, or it is today and nothing was read yet);
  `not-read-since` (it has passed with no reading on or after it); `met` or
  `not-met` (the judged reading inside or outside the target); `cannot-say`
  (a would-be `met` while a marked caution holds). `verdict.reading` is the
  place in `readings` of the reading it speaks of: the judged one, or the
  latest. `verdict.gap` is how far that reading is outside the target, for
  every `not-met` and for a `not-yet` whose latest reading is outside; absent
  at or inside it.
- **Cautions**, in this order, the marked ones turning `met` into
  `cannot-say`: `not-defined`\*, `definitions-differ`\*, `targets-differ`\*
  (two standing targets differ in bound, value or judged day),
  `definition-changed`\* (one per day after the baseline and on or before the
  latest reading on which a definition's text or unit differs from every
  definition standing the day before; a first definition written after the
  baseline, or the same words said again, is no change), `one-reading`\*,
  `baseline-said`\* (a said baseline beside a seen or written latest value),
  `readings-differ` (one per day with two values), `small-sample` (the latest
  value rests on under 10 cases), `no-balance` (one per goal this one pulls
  against, either way, that has no measure). The page leaves `not-defined` out
  of the lines under the verdict while every value was recorded by hand, whose
  form asks for no definition; a `cannot-say` that rests on it still says it.
- `counted` and `unit` are the standing definition's, the first by date when
  two stand; `target` is the standing target, the first by date when two
  stand.

Numbers are JSON numbers (`14`, `11.2`). A golden answer for a fixture folder
whose goals give every verdict and every caution is
`src-tauri/crates/organization-documents/tests/fixtures/organization-measures.json`.

### Recording how a promise ended

**Record the outcome** stands on an open promise in three places: Today's first
risk, the risk opened in place, and the promise's own document on
Organization. A promise is open while no standing `state` claim says `done` or
`dropped`. The press opens a form that asks what happened to the promise by
name (It is done, It was dropped; neither chosen beforehand), how the person
knows it (I was told, by which of the folder's roles, or I saw it), the day
they heard or saw it, today unless changed, and one sentence. A line beside the
greyed Record says the first answer still missing. Closing the form with a
sentence typed asks first.

Record goes through `organization_add_relation` with `says: state` and `to:
done` or `dropped` (`hand_write/closed_promise.rs`): the note
`sources/notes/<when>-<n>.md`, a `state` claim quoting it, and the read log,
through the same judge as a relation. Earlier claims stay in the file. The
promise leaves Today's risks and promises, the next risk takes the first
place and the focus, and Organization keeps the document open with its new
state marked. A toast names the promise and offers **Undo**, which puts the
three files back while each is still what the write left; a refusal that can
pass (unsaved words in the note, a folder changing meanwhile) offers it again.
The page holds the form, so a new read of the folder never takes it away with
what was typed.

| code (`organization-hand-…`) | when |
|---|---|
| `not-a-promise` | the document is not a commitment |
| `not-an-end` | the state is neither `done` nor `dropped` |
| `already-closed` | another writer recorded an outcome first; the page reads again and the form no longer offers Record |
| `newer-state` | the day is before the promise's last recorded state; the detail is that day, which the form names. When that day is still to come, no day fits, and the form says to correct it in the file |
| the others | as for a relation |

### Adding a value by hand

**Record a number** in the selected measure's heading on `/measures` opens the
Map relation form's sibling (the same dialog): the number, holding the focus
as the form opens, with the measure's unit beside it; the day, today unless
changed, with the number of cases (optional) beside it; how the person knows
it (I was told, by which of the folder's roles, or I saw it; never written);
and one sentence. Enter in the number or the sentence adds it once the day,
the basis and the sentence would pass the write's own checks; whether the
number is a plain number is the write's to say, beside the number. Escape,
Cancel or a press outside closes the form and the focus goes back to Record a
number; with something typed it asks first, as leaving the screen does. The form also takes a
goal without a measure and a typed name. The sentence's example speaks of what
was heard or, once I saw it is chosen or alone, of what was seen. While the form's button is greyed, a
line beside it says the first answer still missing (Choose how you know it
first), as in Set target and the Map's relation form; Have it fixed and Ask to
fix the form say what they wait for the same way.

`organization_add_reading(rootPath, goal, name, value, basis, by, when,
sample, sentence, today)` (`hand_write.rs` `new_reading`) writes what a hand
relation writes, from one read and through the same judge: the note
`sources/notes/<when>-<n>.md` holding the sentence (the speaker's role title
on its first line for `said`), a `reading` claim on the goal quoting it, and
the read log naming the note. The claim carries the name, the value as typed
(trimmed), `sample` when given, the basis, `by` for `said`, `when`, the note
and the quote; the goal's other bytes stay. A name the goal's measure claims
already carry, compared as fact names are, is written as that measure
carries it; any other makes a new measure whose one value this is (no
target). It answers the note, the name as written and the receipt; a failed
later file takes the earlier ones back, as for a relation.

| code (`organization-hand-…`) | when |
|---|---|
| `not-a-document` | the goal is not a readable document of the folder |
| `not-a-goal` | the document is not a goal |
| `measure-name` | a name shorter than 2 or longer than 40 visible characters |
| `not-a-number` | the value is not a plain number (`about 9`, `3,500`); the detail is the value |
| `sample` | the number of cases is not a whole number of 1 or more |
| `written-by-hand`, `basis`, `speaker` | as for a relation |
| `when` | not a date, or after today |
| `sentence` | as for a relation |
| `judged`, `claims-layout`, `no-free-name` | as for a relation |

The page marks the goal and the read log as the app's own before the call and
the note after it (a refusal takes the marks back), re-reads, and shows the
new value selected on the chart with its reading open. A toast says Value
added with **Undo**, and the reading says Added by hand just now · Undo while
it is this page's last hand write; receipts live in memory only. Undo is
`organization_undo_hand_write`, as on the Map: it takes the three files back
only while each is the version the write left, and a refused Undo says the
file changed since and changes nothing.

### Setting a target by hand

**Set a target** after the verdict sentence of a measure with no standing
target opens Record a number's sibling: the number first, holding the focus as the
form opens, with the measure's unit beside it and **At most** or **At least**
on the same line (at most unless changed); the day it is judged on
(optional, any day); how the person knows it (told by a role, or saw it); and
one sentence. It is dated today, the day it is set down. Enter in the number or
the sentence sets it once the basis and the sentence would pass. Closing it
with something typed asks first.

`organization_set_target(rootPath, goal, name, bound, value, judged, basis, by,
sentence, today)` (`hand_write.rs` `new_target`) writes as a value does, from
one read and through the same judge: the note `sources/notes/<today>-<n>.md`,
one `at_most` or `at_least` claim on the goal with the measure's name as the
goal carries it, the value as typed (trimmed), `judged` when given, the basis,
`by` for `said`, `when` today, the note and the quote, and the read log naming
the note. It answers as a value does (note, name, receipt), and the same Undo
takes the three files back byte for byte. Changing a target that stands is not
a hand write: such a measure is refused.

| code (`organization-hand-…`) | when |
|---|---|
| `not-a-document`, `not-a-goal` | as for a value |
| `not-a-measure` | the goal carries no measure of that name |
| `has-target` | a target stands for the measure today |
| `bound` | not `at_most` or `at_least` |
| `not-a-number` | the value is not a plain number; shown beside the number |
| `judged-day` | the judged day is not a date; shown beside it |
| `written-by-hand`, `basis`, `speaker`, `sentence`, `judged`, `claims-layout`, `no-free-name` | as for a value |

A toast says Target set with **Undo**; the verdict sentence then speaks of the
target.

## Flow: the order of work

A piece of recurring work can say its steps and their order
([the plan](../specs/2026-12-05-organization-flow.md)): a step is a `work`
document that is `part_of` its process, a step says `then` of the step a case
goes to next, and a goal says `changes` of the step or process it means to
change. Each is a claim with its basis, date, file and quote, so the manual's
path and the path the engineer saw stand side by side. The Flow tab draws them
(below); the Map shows them as ordinary relations.

### The shape

| type | says | value | how many |
|---|---|---|---|
| work | `part_of` | → work: the process this step belongs to | one |
| work | `then` | → work: the step a case goes to next | many |
| goal | `changes` | → work: the step or process this goal means to change | many |

A `then` claim may carry `if`: the condition under which a case goes that way,
one line as the source gives it, at most 80 visible characters (a fact's
value's limit; it is a label on an arrow). A unit's `part_of` keeps its own
row and meaning.

| code | when |
|---|---|
| `unknown-relation` | `part_of` on a type other than a unit or a work, `then` on any type but a work, `changes` on any type but a goal |
| `target-type` | a `then` or a work's `part_of` to anything but a work, a `changes` to anything but a work |
| `if-not-on-then` | `if` on any other word, a fact and a measure word among them |
| `bad-if` | an `if` that is empty or over 80 visible characters |
| `then-to-itself` | a `then` to its own document |
| `part-of-itself` | a work `part_of` itself |
| `part-of-ring` | a work `part_of` that closes a ring: every `part_of` on the ring |
| `then-with-own-process` | a `then` between a work that has steps and one of its own steps, either way |
| `then-across-processes` | a `then` whose two ends are not both `part_of` one work |

The last three read every work document of the folder: only claims no person
ruled out count, every kept `part_of` counts whatever its dates, and a ring is
judged first, so a `part_of` on a ring makes no process. Every code is set
aside at a write, never refused: the three that read other documents depend on
writes the same turn may still bring, and the folder's next read judges them
again. `steps` and `takes` are unchanged.

Which answers read the new words: the overview and the Map's input list them
as any relation (`then` and a step's `part_of` are lines between work
documents); the signals treat them as any relation (two standing `part_of`
answers of a step differ); the org chart reads only units' `part_of`; the
report and the brief before a meeting list no step: neither lists a `then` or a
step's `part_of` among its places, and the brief leaves them out of a seat's
last word. A step with no doer is "not known yet" in every answer, as any work
with no `done_by` is. No answer of a folder without the new words changes: the
existing golden files hold it.

### The answer

`organization_flow(rootPath, today)` reads the folder on the read pool and
answers every process on `today`; a `today` that is not a date is refused as
`organization-bad-today`. A process is a work another work's standing
`part_of` names; processes come with the most steps first, then in the
folder's order, and the work documents that have no step and are no step of
another are listed under `withoutSteps`. Per process:

- **steps**, in order: the layer (the longest way from a first step, a step no
  `then` points to, with loops cut at the returning arrow), the doers (standing
  `done_by` answers with their bases), the row (the first doer; with none of
  its own, the process's doer when the process has exactly one standing
  `done_by`; else none), the
  systems it uses, each `takes` answer, the bases it rests on (its `part_of`,
  its arrows, its doers), and `onlyWritten` and `noDoer`;
- **rows**: the doers in the order a case first reaches them, then "not known"
  (`null`) when a step has no row;
- **arrows**: the bases, each `if` with its basis, `onlyWritten`,
  `onlySeenOrSaid`, `returns`, and `skips`;
- **gates**: each decision a step needs, its thresholds and who decides, each
  with its bases, and whether accounts differ (the overview's own list);
- **commitments**: the open ones about the process, a step, or a system a step
  uses, with their due date and whether it has passed (the signals' own rule);
- **goals** that change the process or a step, each measure with its latest
  value, target and verdict from the measures' answer;
- **count**: the steps resting on each basis, and each standing `steps` answer
  whose number differs from the count of its basis.

The four marks: `onlyWritten` is a step resting on written claims alone that
an arrow with a seen claim goes around, and a written-only arrow touching such
a step; `onlySeenOrSaid` is an arrow with no written claim in a process some
written arrow has (a process with one account marks none); `noDoer` is a step
with no standing `done_by` of its own, even when it is drawn in its process's
doer's row: that row is a placement default, not a claim that the doer does the
step; `returns` is an arrow back to a step on the way to
its start, the walk following written arrows first. `skips` lists, for an
arrow with no written claim, the steps on a written way from its start to its
end. The process itself is never a step of its own flow: a `then` between it
and a step is set aside, and one that survives draws nothing. **count** has
`steps`, the process's steps, and `ordered`, those some `then` enters or
leaves; the list and a find turn's arrival read `steps`. A step no `then`
touches has no stated order: it comes after every ordered step, one layer past
the last, and its `number` is null; the ordered steps are numbered from 1. A
step's `takesDiffer` says the accounts of how long it takes differ. The rules in full are the doc comment of
`process_flow.rs`. A golden answer for a fixture folder with a manual's five
steps, an observed path of three, a loop, a gate whose thresholds differ, a
past-due commitment and a goal with a measure, and a second process with one
account, is
`src-tauri/crates/organization-documents/tests/fixtures/organization-flow.json`;
its Map input is `organization-flow-map.json` beside it.

### Find the flow in the sources

`buildFindFlowRequest` (`src/views/organization-flow/lib/`) builds the request
for one work: one turn that names the folder, the work, its existing steps and
at most eight sources (those the work and its steps cite, newest first, then
the newest files no claim cites; never a typed note) only inside fenced data
blocks, hands over `organization/_template.md`, and asks for steps, their
order and open questions inside `organization/work/` only. It is written in
English and Korean; any other locale gets the English words and is asked for
an answer in its own language. The button that sends it, after the same shape file refresh as Find
measures in the sources, belongs to the Flow tab.

### Flow: the tab

`/flow` (`src/views/organization-flow/`) draws one process of the folder from
`organization_flow`. Rust decides the order of steps, each step's row and
layer, which arrow returns or skips, the marks, whether accounts differ and the
counts. `settleFlow` (`model/flow-geometry.ts`) turns them into places with
words measured in the page's own type: it makes a layer as many columns as the
steps it puts in one row, gives each arrow one fixed shape and its lanes, wraps
conditions, and sizes columns, gaps and rows. It runs once per process; a
resize only spreads the settled columns (`spreadFlow`). It stays in TypeScript
because the sizes of words are the browser's; its work is linear in steps and
arrows, counted by its tests.

- **The header** names the process, then what it counts: "5 steps · 5 in
  documents · 2 heard said · 3 seen first-hand", and under it one quiet
  sentence of what the screen is for. At the top right the find action, and
  beside it the sentence about what it sends, which names the action first:
  "Pressing “Find the flow in the sources” has the coding agent read the work
  and its sources." then what the agent's provider receives; the button is
  described by it.
- **The drawing.** A row for each seat or unit that holds a step, in the
  answer's order, named at the left, each as tall as its own words need, then
  "Not known yet" for a step that names no doer in a process with no single
  doer; a row whose seat holds no step is not drawn. A step that names no doer
  in a process with one doer stands in that doer's row, and its panel line and
  its name say so: "done by Claims team lead, as the whole process is; not
  stated for this step", with the not-known mark.
  Columns are the answer's layers, and two steps of one layer in one row stand
  side by side. A step is a disc with the work glyph, its title and system
  chips under it on one line per row; a step only the written account has is
  hollow. An arrow wears the stroke of its basis, as on the Map, and is one
  smooth curve from the right of the mark it leaves to the left of the one it
  enters: straight within a row, an S between rows, an arc over the steps it
  skips, a turn under its row for a return; it bends only in a lane of a gap
  between columns. Two arrows between the same steps share their ports and
  part in their own lanes. Every arrow starts and ends the same gap from the
  marks it meets, and its `if` stands whole, wrapped, against its own arrow and
  nearer to it than to any other: over the level run of an arc or a return,
  beside the turn into the row it goes to, over the top arrow out of a step, or
  under the bottom one. Guaranteed and tested: no
  arrow comes nearer another mark than that gap, and none within 4 px of a
  word or another arrow's `if`; no word overlaps another. Not guaranteed:
  arrows may cross each other. Gaps and rows reserve that room; nothing is
  moved until it fits. Every decision a step needs is a diamond on the way out
  of it, one after another, every arrow out of the step leaves from the last,
  and under the step each lists
  the thresholds by each account and who decides, with the differs mark where
  accounts differ. How long a step takes is words beside it, one value per
  account in that account's ink. A commitment hangs from its system or step,
  red only past due; a goal that changes a step is a mark above it with its
  name and, under it, its first measure's latest value and target, and a goal that changes the process is a chip beside its name
  with the latest value, the target and the verdict.
  Steps whose order no `then` states stand apart at the right end, after a
  wider gap and under the caption "Order not stated"; they are never numbered
  among the ordered ones, so none of them reads as the start.
- **The key**, one line at the bottom beside the row names, names only what
  the process has. While the
  pointer or the focus is on an account, that account stays in full ink and the
  rest recede to the Map's recede alpha; pressed, it holds until pressed again
  or Escape. Nothing moves or hides. Each step and arrow carries `data-ink`.
- **A step pressed** opens a compact panel at the right inset: the type and
  title, then one table of who does it, what it uses, how long by each
  account, where a case goes next and under which condition, and what it
  needs decided, each answer with its basis stroke; then Open in Organization.
  The panel takes its own place beside the drawing, which keeps its layout
  and scrolls so the pressed step and its gate's lines stay in view. Each step is a button named "Step 2 of 5, Check
  the policy, done by Claims handler", counted among the ordered steps, or
  "Order not stated, …" for a step no `then` touches; the arrow keys walk the steps in order
  and across rows, and Escape closes the panel and returns the focus.
- **Several processes** list at the left, most steps first, the work without
  steps under "No steps yet" with Find the flow in the sources beside each. A
  process with steps offers it quietly at the top right. One press refreshes
  the shape file, sends one request and opens the folder's conversation, a
  second press sends nothing, and the turn's end says how many steps and
  questions arrived. A folder with no steps at all is one stage with a small
  drawing of three steps in the three strokes and that one action.
- **Arrival.** The first time a process is drawn, a light runs once along its
  seen path, else its written one, from first to last step, at the Map light's
  speed; what it passed stays lit until it ends, then it rests. A re-render
  does not restart it, and with reduced motion it does not run.

The Map reads no search parameter that would select a step, so the panel does
not offer "Show on Map".

## How sure, what might break, and Today's answer

Three answers the crate computes from the claims a folder already holds
([the plan](../specs/2026-12-05-organization-today.md)): a step for every
standing answer, the risks, and Today's one read. The Today tab draws them
and Organization's detail shows each answer's step; the step marks on the
Map and "I checked this" are later slices.

### How sure

Every standing answer gets one step and its reasons, never a number. A
**voice** is one independent account among the answer's standing claims:
seeing is the engineer's one voice, a `said` claim is its speaker's, a
`written` claim is its source file's. A said voice is on its **own ground**
when the document is the speaker's seat or unit, when that seat or unit does,
owns, decides or promised it (its standing `done_by`, `owned_by`,
`decided_by` or `promised_by`), or when the claim is a stance on a goal
naming that seat or unit, as the secondhand signal reads a stance. An answer
is **fresh** when its newest standing claim is at most 60 days old
(`FRESH_WINDOW_DAYS`): 60 days is fresh, 61 is not.

| Step | First that holds |
|---|---|
| `differ` | the relation takes one answer at a time and accounts differ there (the overview's own signal) |
| `firm` | fresh, and seen or at least two voices |
| `stated` | fresh with one voice that is written or on its own ground; or firm but no longer fresh |
| `thin` | anything else |

The reasons are data: each voice (basis, the speaker's role when said, the
file when written, its newest day, its own ground), the newest day, how many
days old and whether fresh, and for `differ` every standing answer of the
place with its voices. `organization_certainty(rootPath, today)` answers
every standing answer of the folder in Organization's order, for the marks
that will show without Today.

### What might break

| Kind | When | Seats to ask |
|---|---|---|
| `blocked` | an open promise past its due day, or due within two days (today counts as zero) | its standing promisers |
| `differingOnPath` | a decision some work `needs` or a system some work `uses` where accounts differ, its decider is not known, or no access grant stands | the speakers behind the differing answers and the seats those answers name; where nothing stands, the seats its open questions ask |
| `opposed` | a goal with a standing `opposed_by`, or two goals one of which `pulls_against` the other | those that oppose and those that want |
| `oneSeat` | a role that alone decides three or more decisions, or is the only access grant of a system some work uses; it names everything that role alone decides or grants | none |
| `thinLoadBearing` | a thin answer on a document four or more other documents link to, on a relation those documents act through (`LOAD_BEARING_RELATIONS`: who owns, grants access, does, decides or promises; what is used, needed, due or decided; who wants or opposes a goal) | whose word there would be own ground: the role itself, a unit's roles, or the document's doers, owners, deciders and promisers |

The state words hold no step between `promised` and `done`, so every open
promise counts as one whose state has not moved. Each risk names what it is
about (the first document is its subject), its reasons as the answers it
rests on with their steps (an answer of `null` where nothing stands), the
seats to ask, how many documents link to its subject, and for a blocked
promise the days late or until. Order: blocked by days late, then those due
soonest; then the other kinds in the table's order, each by how many
documents link to its subject, most first. The thresholds are named
constants (`DUE_SOON_DAYS`, `ONE_SEAT_DECISIONS`, `LOAD_BEARING_LINKS`). No
kind reads who holds a seat. Where a seat sits in the chart (`in`,
`reports_to`, `part_of`), who holds it, an end day, a work's steps and time,
`about` and a free fact never make a thin answer load-bearing: nothing that
links to the document rests on them, so no sentence could say what would go
wrong. A seat is linked from everything it does, so before this rule a
seat's membership heard once was listed as a risk.

### What Today's answer holds

`organization_today(rootPath, today, since, seat)` reads the folder on the
read pool. `since` is the day the person last looked (`null` on the first
open) and `seat` the role they said is theirs (`null` when not said; a slug
that names no role of the folder is no seat). A `today` or `since` that is
not a date is refused as `organization-bad-today` or
`organization-bad-since`.

- **Risks**, in the order above.
- **Promises**: every open promise with from, to, due day, state, days late
  or days until, and `mine` as `give` or `receive` once the seat is known;
  past due first, then by due day, those with no day last.
- **New since**: the standing answers whose newest claim arrived on or after
  `since`, each with its step, latest first. A claim arrives on the later of
  its own `when` and the first day the read log lists its source: a manual
  dated months ago but read this week is new, and a claim whose source no
  read entry lists arrives on its own day. On the first open the count runs
  from the folder's first read day, and says so (`fromFirstRead`).
  `everyAnswerNew` is set when every standing answer of the folder arrived
  in the window, so none of them is news against an older one.
- **To ask**: at most four open questions, those on a document a risk is
  about first, each with the seat its `(ask …)` names; the total of every
  open question; and how many name each seat.
- **Drafts waiting**: the deliverables with no `## Mine` yet, newest first.
- **Sources unread**, as the overview counts them.
- **Calm**: on a day with nothing new and no promise past due, the open
  promises due within the next five days.

The golden answers for the fixture folder
`src-tauri/crates/organization-documents/tests/fixtures/today-folder` on
2026-12-10 are `organization-certainty.json` and `organization-today.json`
beside it (`tests/fixture_today.rs`); the e2e bridge answers both commands
from them.

## Kept apart from code

An organization document never carries `kind:`, so the map, the concept count
and every concept tool already skip it. In an organization folder (documents
under `organization/` and no map) no conversation of the app attaches
Atlas's MCP server: its concept tools have nothing to read there, and one
concept written would turn the folder into a codebase folder. The server
itself refuses `organization/` slugs, which covers a codebase folder that
holds them. The API-key agent has no entry in an organization folder: it
lives in the map's dock, and the map sends an organization folder to
Organization. The validation does not report its
missing `kind:` (the app's count and `validate_vault`), as it does not for a
wiki page.

## Not yet

An address that opens one source file, and a Wiki Sources tab that, in an
organization folder, leaves out what is about wiki pages.
