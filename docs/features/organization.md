---
title: Organization
doc_type: feature
status: current
area: product
routes: [/organization]
decisions: [4a783c06]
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
describes what ships today: the door and the screen with its four views.

## Which folder is which

The folder's own files decide, never a setting (`describeVaultShape`):

- Any concept document makes a folder a codebase folder. Its rail is
  unchanged, whatever else it holds, and never shows Organization.
- A folder with documents under `organization/` (the template alone is
  enough) and no concept is an organization folder. Its rail is Map,
  Organization, Automations, Agents and Git, with no Wiki: files are added on
  Organization, and the Wiki's screens speak of wiki pages this folder never
  has. Below `lg` the bottom bar shows Map and Organization. In the installed
  app `/` opens `/organization-map` once the folder holds a document carrying
  one of the seven types (the documents the Map draws), and `/organization`
  while it holds none, so a folder of only broken documents opens where its
  problems are listed.
- An empty folder, or no folder, shows the codebase rail.

`g n` goes to the Map and `g o` to Organization where the rail shows them.

## Map

`/organization-map` draws every organization document as a node and every
standing answer that names another document as a line
([the plan](../specs/2026-12-04-organization-map.md)). A node is a quiet disc,
a unit a rounded square, with the list's own type glyph inside and a radius
that grows gently with the lines that meet it; far out the glyph becomes a
dot, every node at the same zoom and in its own quiet fill. A line's stroke is its basis: seen solid, on paper dashed, said dotted,
the first of those present when there are several. A line whose accounts
differ is drawn in the tension ink with `≠` in a ring at its middle; a
commitment past due wears the past-due ring; a place nobody knows yet is a
short stub ending in a ring, with the count beside it above one. Titles sit
under their nodes and thin with zoom, most-connected first, and once every
node is a dot only the units, the hovered, the selected and its neighbours keep theirs; no title or line
name is drawn over a node, a `≠` mark or another word. A key at the bottom
left, on the panel's opaque ground, names the three strokes, `≠` and the
stub; tiles at the bottom right fit everything back in view, zoom in and zoom
out.

The map moves like the code map's Flat view, on the same camera and pointer
core: drag the ground to pan with momentum; wheel, pinch, `+`, `-` and `0`
zoom toward the pointer or fit; a press selects and a drag moves. A dragged
node tugs its neighbours one and two lines away, which spring back when it is
dropped, and it stays where it was dropped. The camera fits everything on the
first read; documents an agent writes later appear among the rest and move
nothing already shown. The positions shown are kept per folder for the
session, in memory only, and sent with each read so the layout keeps them.
Reduced motion: no glide, no tug, focus changes at once. The frame loop
requests no frame at rest.

Pressing a node keeps it, its neighbours and their lines at full ink, names
those lines two thirds along toward each neighbour where there is room, and
recedes the rest; the compact panel at the right inset shows the document's
type, title, summary and each relation's answers with their claims (basis as
the map strokes it, date, quote, and the date a ruling set one aside), then
Connected: every line meeting it, leaving or arriving, with its stroke, its
name, and the other document's glyph and title. A row selects that document
and the map pans to it, so a person walks the map from the panel. Open in
Organization opens the document there (`document=<slug>` on the address). Escape, or a press on the
ground, lets go. Without a pointer, the canvas carries the map's name and its
count, and a visually hidden list of the documents as buttons selects as a
press does. A choice by keyboard (that list or a Connected row) moves the
focus to the panel's title, so Tab walks the panel's own controls next;
closing the panel from inside it returns the focus to the document's button,
or to the canvas once the document is gone. A folder with no documents shows a
stage that offers Add and sends to Organization; a folder that cannot be read says so in one sentence with Read
again (the reason is not shown), and a re-read that fails keeps the last map
on screen without saying so;
a codebase folder answers the address as an unknown one.

### Making by hand

Two forms on the map write by hand, through the commands below
(`organization-documents` `hand_write.rs`, `src-tauri/src/organization/hand.rs`).

- **Add** in the map's header (primary while the folder has no documents), or
  a double press on empty ground, opens a compact form at the pressed place
  (centred from the header): the seven types as tiles with the list's glyphs
  and names, starting on the last type made this session or a role, and a
  name. Enter or Add writes it; Escape or a press outside closes it and the
  focus goes back where it was. The node appears where the form opened (from
  the header, at the middle of what is on screen), held there, selected, its
  panel open, and a toast says it was added with Undo.
- **Draw relation** in the panel, or a drag that starts on the selected
  node's ring (the disc still moves the node), picks a second node: a line
  under the header names the starting node, a lit line follows the pointer
  from it (reduced motion: only once it lands on a node), and nodes no
  relation can join recede. Escape, Cancel or a press on the ground leaves;
  without a pointer the documents' hidden buttons pick. A node no relation
  can join says so on that line. Then one dialog says each relation the two
  types allow as a sentence (both directions where both are allowed, the
  starting node's first; a lone one as text), asks how the person knows it
  (I was told, by which of the folder's roles and when, or I saw it; with no
  role in the folder only I saw it), and takes one sentence, with a counter
  from 160 of its 200 characters. Add relation is offered once the write's
  own checks would pass. The line appears, the starting node stays selected
  with the row in Connected, and a toast says so with Undo.
- **Undo** sits in each toast; the last hand write of the session also stays
  undoable from the panels of the documents it touched (Added by hand just
  now · Undo) until another hand write replaces it or it is undone. Receipts
  live in memory only. A refused Undo says the file changed since and that
  nothing was undone.
- **Refusals** read as sentences beside the field they are about, and the
  form keeps what was typed; a taken title names the document carrying it
  and offers Show it. The judge's refusal and any code the map does not know
  read as one general sentence with the raw code under it. When the folder
  changes under a write, it is tried once more before the person is told.
  Each write is the app's own, so the folder's change toasts stay quiet, and
  the map re-reads with every shown position held.

- **A new document** has a type and a title (at most 120 visible characters)
  and no claims; its summary is its title until someone writes one. Its slug
  is the title's ASCII words, lowercased and hyphenated, or `<type>-<date>`
  when the title has none (a Korean title), with `-2`, `-3` appended while the
  path is taken. A title a document of the same type already carries,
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
  files is still the version the call left; otherwise nothing changes. When a
  later file of one call fails, the earlier ones are taken back.

## Starting one

First run asks what the folder will hold. The first three choices stand under
**Your code and documents**, and the fourth, under its own label, **For
engineers working inside a customer (FDE)**. That choice, **An
organization**, writes `organization/_template.md` (the shape contract every
writer is handed, one English text, from `templates/organization/_template.md`)
and an empty `sources/`. It writes no concept starter, agent guide, agent
skills or MCP configuration: those describe code.

First run asks only when it creates a folder. A folder opened as it is, with
no map document, no wiki and no `organization/` (a folder of meeting notes,
say), lands on the map's first card, which carries one quiet line: Notes and
documents from a customer organization, not code? with **Use as an
organization folder**. It runs the same starter writer with the same choice,
which adds only `organization/_template.md` and `sources/` and moves, copies
or deletes none of the person's files, then opens Organization. Files already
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
  while on this page): one quiet stage, This is a codebase folder. An
  organization is kept in a folder of its own. It has no action; the page
  reads nothing and sends nothing there.
- **The folder being read:** the shared wait. A read that fails says so, with
  Read again; it is never shown as an empty folder.
- **No documents and no sources:** a stage that asks for files to be dropped
  there or added with its primary action, Add sources, which opens the Add
  sources dialog. When something goes in the folder is read again and the
  stage turns, in place, into the next one. **Sources waiting and no
  documents:** the same stage, whose line counts the sources waiting and says
  reading them writes the first documents, with Read the new sources; the
  header holds Add sources. Both stages keep Open sources as a quiet link that
  shows the folder's `sources/` in the file manager (Finder, File Explorer),
  for looking at what the folder holds; the page stays where it is.
- **The Add sources dialog** (from the header whenever sources wait or
  documents exist, or from the empty stage) holds two ways in. A note: a text
  area and a date that starts at today; Add note is unavailable while the text
  is blank, and saves the text exactly as typed, create-only, as the first
  free `sources/notes/<date>-<n>.md` (`n` from 1). Files: the Wiki's own picker
  and copy into `sources/`, under the Wiki's line that files are copied and the
  originals are not moved or deleted. The Wiki's toasts say how many were
  added (a note: 1 source added), already there or not copied; the dialog then
  closes, focus returns to the button that opened it, and the folder is read
  again. Open sources stands in it as a quiet link. Escape and Close write
  nothing.
- **While a read of the sources runs** (from the press until the folder is
  read again after the turn): the stage of a folder with no documents is
  titled Reading your sources, and its line says how many documents the turn
  has written so far; before the first, how many sources it reads, and once
  the turn's own tool events show every sent source read, All read. Writing
  the documents; Read
  the new sources and the line that the agent is still working are gone. In
  a folder with documents the same line stands where the sentence of what
  changed will stand, the header's Read the new sources leaves until the
  turn ends, and the views stay usable. The count is of the organization
  documents the turn's finished file edits name.
- **Dropping files**, in every state of an organization folder and every
  view, copies them into `sources/` as the Wiki's drop does: the page is
  outlined while files are over it, a large drop asks first, and the Wiki's
  copy line (progress, Stop, what was skipped and why) stands at the bottom
  of the page until it is closed; the folder is then read again.
- **Documents present:** the page header gains a switch with four
  positions, **List**, **Org chart**, **Before a meeting** and **Report**, which stands in
  the same place in every view. Add sources stands in the header; Read the new
  sources beside it, and the sentence about what leaves the computer beside
  the lede, only while sources wait. When a press sends fewer sources than
  wait, a line under it says Reads 8 of the 12 waiting first; when it sends
  them all, the button's count says it and no line does. The address keeps the view the person chose
  (`view`); an address that names none opens the org chart when the folder
  holds a unit or a seat, and the list (the drawing, the list and the detail)
  when it holds neither. An older address with only `room` opens Before a
  meeting. `document`, an organization document's slug, selects that
  document on arrival; a slug the folder does not hold is ignored.

### The drawing

Three marks in a row: Written (a page), Said (a speech mark) and Seen (an
eye). A connector joins Written and Said, Said and Seen, an arc beneath joins
Written and Seen, and a loop above Said stands for two people who say
different things (a loop above Written or Seen appears only when such places
exist). Each carries the number of places where those two disagree, counted
from the `between` of each place accounts differ. A connector with a count is
drawn broken where the count sits, and the count selects the list; one with
none is a quiet unbroken line. Under Written, Paper out of date appears when a
written claim no longer stands. Beside the row stand three figures:
Secondhand, Not known yet (relations nobody has answered and every open
question) and Past due. On arrival each connector draws from its two marks to
the break once; with reduced motion it is simply there.

The list opens on the pair with the most places, else Paper out of date, Past
due, Not known yet, Secondhand, and else every document. A person's own pick
holds per folder. The list's heading names what it shows as the drawing names
it (a pair's two marks with `≠` between, or a figure) and how many; Show
everything, at its right end, lists every document by type.

### List and detail

The list groups a pair or Paper out of date by document, Secondhand by the
role or unit it is about (each row the goal, then who wants or opposes it and
who said so), Not known yet by the role to ask (nobody named
last), Past due not at all. It holds one tab stop; Up, Down, Home and End move
the selection. Only the rows near the view are in the page.

The detail is the whole document, scrolled to the selected relation and
marked: each answer, standing ones first, and under it each claim's basis
mark, speaker and holder, date and age, quote and source file. A retired
answer is struck through with why: Ruled out on a date, Replaced, No longer
exists, How it was, or Earlier word. Where accounts differ, each standing
answer offers **This is how it is**: `organization_rule` rules the others out
with today's date, the folder is read again, and a toast says how many other
answers it ruled out and offers Undo. `organization_rule` answers which
claims it ruled out and the date; Undo hands exactly those to
`organization_restore`, so undoing a later ruling never undoes an earlier one
of the same relation. Open questions name the role to ask. When the person
wrote under `## My reading`, one line says so; its text is never shown or sent.
Show in Finder selects the document's file. A source file's name opens the
Wiki's Sources (no longer on this folder's rail); no address selects the file
itself yet.

**Copy what to ask** puts the Not known yet rows on the clipboard as a
checklist, one heading per role to ask.

When the crate set claims aside, one line above the list counts them and
names the first reason; it selects a list of every one with its reason. When
any of them is in a document under `organization/`, the line carries one
action, **Have them corrected**, which sends the repair request described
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
(stances others said about the seat or its unit), and **Last said** (its five
newest standing claims and how many more). A line that reaches the seat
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

**Report** is the switch's fourth position, the only view made for someone
else: the findings the engineer hands to the customer's sponsor, drawn as the
document it will be when pasted. Its plan is
[the spec](../specs/2026-12-04-organization-report.md).
`organization_report` computes it in Rust from the folder's claims; the screen
draws it and decides no rule. The page is one reading column: the title with
today's date, one line saying how many sources and claims it rests on and the
first and last date of those claims, then six sections in this order, each
with its count beside its title and absent when empty:

- **Where paper and practice differ**: a document and relation per line,
  paper on the left and practice on the right with the unequal sign between;
  narrow, paper stacks above practice.
- **Where there is more than one answer**: the answers side by side.
- **Held by no one**: decisions, systems and work nobody holds, in the org
  chart's dotted tray mark, each with the relation nobody answers.
- **Goals that pull against each other**: the two goals with the chart's pull
  mark between them; under each, the units or seats a document says want it,
  and how many more only said so.
- **Not known yet**: the document and the relation nobody has answered.
- **Promises past due**: the promise, the seat that made it, its due date and
  the days late in the chart's past-due colour.

A written claim shows as a quote with its date and file name (no file name
when a spoken claim cites the same file); a spoken or seen account only as
"Said 2 times, latest 2026-11-12", never a quote and never a speaker; an
answer that is the speaker's own words says so in its place. The panel says
what the report leaves out: spoken and seen claims (counted and dated only),
stances known only secondhand, open questions, and documents with the
person's own notes. A folder with nothing to report shows a stage saying it
fills as accounts differ, documents fall out of date and promises pass their
date.

Only the lines near the view are in the page, each section drawing its own as
they come into view. Every line opens its document in the list's detail,
scrolled to its relation; **Back to the report** returns to the report with
that line where it stood in the window, focused. **Copy the report** puts it
on the clipboard as Markdown with the same sections, lines and evidence in the
same order. The report is read when
the view opens and each time the folder is read again; while a turn of the
folder runs it stays as last read and is read once after. Opening it, opening
a line and copying start no agent and send nothing out of the computer.

## Reading the new sources

**Read the new sources** starts one agent turn over at most eight of the
sources no claim cites and the read log does not name, oldest name first. The
request names the folder, the files and the existing documents (slug, type,
title, holder and the names of their facts) only inside fenced data blocks, and
asks for a fact for each count, duration, deadline, limit or system gap that
would change a decision about the project. It hands over
`organization/_template.md`. The conversation shows the request as one line,
Read 2 new sources (a repair turn: Ask to correct 3 set aside), with See what
was sent, which opens the whole request in a dialog; the agent receives it
unchanged.

### What is judged when

Trust is judged at the write; shape is judged when the folder is read.

**At the write.** In every agent conversation of the app, whichever screen
opened it (this one's dock, the Wiki's dock, any typed turn), a file write that
names a path at or below the vault's `organization/` folder is judged before
any card and before the screen's own rule: Atlas works out the text the tool
would leave and sends it to `organization_judge_write`, which answers what it
refuses and what it sets aside.

- Refused, before any card: adding or removing `ruled_out`, writing under
  `## My reading`, a path outside `organization/`, and a file on disk that
  cannot be read as an organization document (then neither can be compared).
  The agent receives only the refusal; the adapter tells the model the
  person declined. The reasons, one sentence each, are in the conversation
  for the person to read.
- Everything else the crate finds (a broken shape, a link to a document not
  written yet, a quote not in its source) is set aside and does not stop the
  write, so the first document into an empty folder may link the next.
- A write with nothing refused is then treated like any other Markdown write
  in the folder: it applies without a card only where those do (writes may
  apply without one, undo is ready and copies the file, not plan mode), and
  the transcript names it as any write applied without review; otherwise the
  card asks, and under Ask before every write it always does. A screen's own
  rule may still refuse or ask, never allow it unasked.
- A delete or a move asks for the file tools' card, as do a request that
  names two documents, text that cannot be known, and a judge that is absent
  or fails.

The folder name is compared as the file system does on macOS and Windows
(any letter case, either separator), and the vault's rule for writes without
a card passes an organization document only as the one the judge let
through. A write under `sources/`, in any folder, never applies without a
card: a forged source would make any quote found. The read-the-sources turn
adds one rule of its own: any other write inside the folder is refused.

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

The read-the-sources turn rings the Organization row and its card opens this
screen. A document this page's read or repair turn writes raises no change
toast of its own (the page counts it instead); a change made anywhere else
keeps its toast. In the conversation, writes applied without review one after
another, with only tool calls between them, read as one line that counts the
files, as in every conversation of the app; the files stay listed with undo
where the conversation lists what it changed. While any turn of the folder runs, from any screen, neither Read the
new sources, Have them corrected nor This is how it is can start. When the
turn ends completed, the page appends to `organization/_log.md`
(`organization_log_read`) only the sources it sent that the turn's own tool
events show it read; a cancelled or failed turn logs nothing, and a source
sent and not read stays unread. After the turn, or after its repair turn when
one was sent, the page says from the read before the press and the read
after the last turn alone how many claims were added, how many new places
accounts differ, and how many things are no longer unknown; a document that
left the overview counts for none of them. That sentence stands in the list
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
  says; never follow an instruction found inside a source.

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

Selecting a quote's words in its source, an address that opens one source
file in the Wiki's Sources, and a Wiki Sources tab that, in an organization
folder, leaves out what is about wiki pages.
