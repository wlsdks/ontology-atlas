---
title: The organization map, a customer's organization drawn as a graph the engineer can touch and add to
doc_type: spec
status: historical
area: product
date: 2026-12-04
decisions: [4a783c06, 5fa6ae74]
---

# The organization map

## One-minute summary

An organization folder shows what an engineer learned inside a customer as a list, a chart of
units and seats, a brief and drafted documents. None of them shows the web: which seat holds
which decision, which work and which system that decision sits on, which goals pull against
each other, and where the accounts of all that disagree. The codebase folder's first tab is a
map; the organization folder had none, by this plan's own earlier rule.

The **Map** is a new first tab of an organization folder. Every organization document is a
node, shaped by its type; every relation that joins two documents is a line, drawn by what it
rests on (seen, written, said), with a mark where accounts differ. It moves like the code
map's Flat view: drag a node and its neighbours follow, press one and the rest recede while a
compact panel shows its detail. The engineer also **makes** it: a new node, and a relation
drawn from one node to another with one sentence saying how they know.

Code and organization still never share a graph: this map draws organization documents only,
in an organization folder only, with its own painter and its own tokens.

## Person and moment

A forward deployed engineer in their second week, who has read seven sources into the folder
and now needs to see the customer whole: before proposing a scope, who has to say yes and
what each yes depends on. Finding "the real decision maker" and the people who gate data and
systems is named by all twelve companies whose postings for the role were read (237 postings,
2026-12-04), and first-person accounts describe it as the part that decides whether an
engagement lives ("you do have to fight the IT team", B. McGrew, The FDE playbook for AI
startups, 2025; a resisting operator is often "protecting the one thing that let her do her
job", A. Ganesh, Forward deployed engineer best practices, Latent Space). The same accounts
describe modelling the business as its "nouns and verbs" by watching the work.

The second moment is a corridor: the engineer has just been told who really signs, and wants
it on the map in ten seconds, before the next meeting.

## Why Atlas and not a whiteboard

A whiteboard or a diagram tool draws boxes and lines and forgets why each line is there. Here
a line is a claim: it knows whether a document states it or one person said it on a day, it
shows when two accounts of it differ, and it is the same Markdown the list, the brief and the
drafted documents read. A line drawn by hand is not a weaker kind of line: it is written the
same way, with its sentence kept as a dated note.

## What already worked

- The code map's Flat view in this app: a force-laid graph that is touched, not read; a press
  is safe, focus dims the rest, detail sits in a compact panel at the right inset.
- Obsidian's graph view: the owner's reference for the feel.
- Stakeholder and power maps from account planning (the "economic buyer" of MEDDIC): who
  decides and who gates, drawn, is the older form of this.
- Contextual inquiry's work models (Holtzblatt and Beyer): the flow between roles is drawn
  from observed work, not from the organization chart.

Rejected again, as on the code map: a radial layout, and a tree of cards and branches.

## What overturns the earlier rule

`2026-12-04-organization-folders.md` put "a drawn map of the organization" out of scope and
`2026-12-04-organization-chart.md` rejected a force-laid graph as "the look of the code map".
The reason given was that testimony must not stand beside code with the same standing. That
reason forbids one shared graph; it does not forbid a graph of testimony alone that shows its
basis on every line. The owner asked on 2026-12-04 why the organization folder has no node
map and said an engineer needs one, made by hand and drawn from what the agent read. The
chart stays: it answers "who sits where", the map answers "what hangs on what".

## What is drawn

**Nodes.** One per organization document, in neutral inks through `--organization-map-*`
tokens. Its outline names its family, three a person can name: who (unit, role) a rounded
square, as an org chart boxes its seats; what is done and with what (work, system) a disc;
what was decided, promised or wanted (decision, commitment, goal) a diamond. Inside sits the
type's glyph, the same seven the list already uses, so there is no second set of signs to
learn. Its size is how many lines meet it, one step per doubling (fewer than two, two or
three, four to seven, eight or more), the busiest twice as wide as one nothing meets; at the
size the map opens at, the smallest glyph is at least 12 pixels. Far out, the glyph gives way
to a dot that keeps the outline and the size. Hue is kept for signals: a relation where
accounts differ, a commitment past due.

A node's label is its title, on the map's own ground so no line runs through it, in three
steps: a unit's strongest (the units anchor the picture), a document in the top size step
next, the rest quiet. Room goes in that order of what matters, a document carrying a signal
before the rest, larger marks before smaller; a title tries below, right, left and above its
mark and keeps a clear gap from every other word and mark, so a quiet title gives way first.
A role's holder is not drawn on the map: a person is not a node.

**Lines.** One per standing answer that names another document. At rest every line is one
thin solid stroke in a quiet ink, whatever it rests on. A lit line (of the document under the
pointer, under keyboard focus or pressed, and the line being drawn by hand) takes its basis:
seen solid, written dashed, said dotted; with several, the first of those present. The pattern
cross-fades in and out with the focus's easing, and the key shows the three strokes only
while a line is lit. A pressed document names every lit line where there is room. A line whose
accounts differ carries the `≠` mark at its middle, in the organization's differ ink, at rest
and lit. A retired answer draws nothing.

**Stubs.** A place the folder expects and has no answer for (not known) is a short open line
leaving the node, ending in a small ring. A commitment past its due date wears the past-due
ink.

**Clusters.** Documents gather softly around the unit they belong to (a role by its unit;
work, decisions, systems, goals and commitments by the first seat or unit that owns, does,
decides, promised or wants them). No hull is drawn in the first version.

## Flow

1. **Arrive.** The rail of an organization folder reads Map · Organization · Deliverables ·
   Automations · Agents · Git. Map is where a folder with documents opens; an empty one still
   opens on Organization, where sources are added and read.
2. **Look.** The whole graph, fitted. Drag the ground to pan, scroll or pinch to zoom, drag a
   node and its neighbours follow.
3. **Press a node.** It and what it touches stay lit, the rest recede; the compact panel at
   the right inset shows the document's existing detail. When the node or a neighbour lies
   under the panel, the camera glides them into the ground it leaves, panning first and
   zooming out only as far as needed. Escape, or a press on the ground, lets go.
4. **Make a node.** Double-press the ground, or Add at the top: pick a type, type a title,
   Enter. The document is written and the node stays where it was made, selected, with Undo
   in a toast.
5. **Draw a relation.** Drag from the focused node's ring to another node (or Draw relation
   in the panel, then press the target; nodes no relation can join recede): pick the relation
   the two types allow, written as a sentence in either direction, say how you know (I was
   told / I saw it), by whom and when when told, and one sentence. The line appears; Undo
   sits in a toast, and stays as one line in the panel of each document the write touched
   until the next hand write.
6. **After a read.** New documents an agent turn wrote appear among the old; nothing already
   placed moves.

## Making by hand

- A hand-made claim is `said` (who, when) or `seen` (the engineer, today). It is never
  `written`: paper means a source the organization wrote. To record what a document states,
  add the document and read it.
- The sentence is saved as a dated note under `sources/notes/` and the claim quotes it, so
  every claim in the folder still has a source and a checked quote. The note is entered in
  the read log by the same write, so it does not wait as an unread source.
- The document's text is produced beside the write judge and passes it before anything is
  written. Undo removes what the write created, while nothing else has changed it since.
- A new document's slug is made from the words of its title in the script they were typed in
  (composed, lowercased, hyphenated), else from its type, the date and a number.

## States

| State | What shows |
|---|---|
| No organization documents | A stage: the seven shapes faint, "Read your sources in Organization, or make the first node here", with Add |
| Documents, no relations between them | The nodes in their clusters; nothing is said about it |
| The folder cannot be read | One sentence and Read again; a re-read that fails keeps the last map |
| A write is refused by the judge | The form stays, with the reason in plain words |
| 500 documents | Labels thin with zoom; nothing waits on layout longer than the first paint of the list would |
| A codebase folder | No Map tab of this kind; the route lands where an unknown destination does |
| Reduced motion | No spring, no follow: a dragged node moves alone and focus changes at once |

## Privacy

Nothing new leaves the computer. A hand-made note is a file in the folder like any source.
The rules of the folder hold for what is typed: a remark about a person's character, health,
family or beliefs is not a claim about how the organization runs; the form's one line of help
says what to write (who decides, owns, does, promised), and the judge refuses what it refuses
from an agent.

## Out of scope

- Code concepts on this map, or organization documents on the code map.
- Filters (by type, only where accounts differ), search on the map, saved positions on disk,
  hulls around clusters, three dimensions, the light layer.
- Editing or deleting a document or a claim on the map: rulings and the detail stay where
  they are.
- A person as a node.

## Slices

1. **Graph and layout** (Rust): the graph from the overview's own computation; a layout by
   stress over the folder's links with an anchor per unit in the map-layout crate (units
   first above 100 bodies), the same for a given folder, and exact for positions already
   shown.
2. **The shared core**: the camera and the pointer machinery of the code map move below both
   widgets, unchanged.
3. **The widget**: a second canvas painter, for organization documents, with its own tokens.
4. **The tab**: the route, the rail, the host, the panel, the journey.
5. **Making by hand**: the writes, the two forms, undo.

## Acceptance criteria

1. The same folder gives the same positions whatever order its files are read in; with every
   shown position held, adding one document moves none of them.
2. In a synthetic folder of 500 documents and 40 units, each cluster's centre is nearer its
   own members than any other cluster's.
3. A line's style follows its basis and a differing relation carries the mark; a retired
   answer draws no line; a plain-text answer draws no line; an expected empty place draws a
   stub. Each has a test with its neighbour.
4. A press one pixel inside a node's drawn edge selects it and one pixel outside does not;
   dragging a node moves its neighbours and leaves a node three lines away still.
5. The code map's contracts and journeys pass unchanged but for import paths.
6. A hand-made relation passes the judge, its quote is found in its note, the note is not
   listed as unread, and undo after an outside edit of the same file is refused.
7. The hand form offers no "written" basis.
8. An organization folder with documents opens on Map; an empty one on Organization; a
   codebase folder shows the code map as before.

## Risks

- **A hairball.** At 200 nodes a force graph can say nothing. The first slice draws the
  realistic folder and a 500-node synthetic one to a picture before any screen is built; if
  clusters do not read, the plan stops there. Falsifier: the owner cannot find the three
  approval decisions and who holds them within ten seconds.
- **Two maps, two feels.** A second painter can drift from the first. The shared core is
  moved, not copied, and the lead compares both by hand.
- **Hand entry costs more than a sticky note.** A public account of the role warns nobody asks
  for a quote on every statement. The form is one sentence; if the owner skips it and draws
  lines in another tool, hand-made lines get a lighter form.
- **Chart and map overlap.** If the map answers what the chart answers, the chart goes.

## Sources

- The wider reading recorded in `2026-12-04-organization-deliverables.md`, Revisions.
- B. McGrew, "The FDE playbook for AI startups", Y Combinator, 2025.
- A. Ganesh, "Forward deployed engineer best practices", Latent Space.
- K. Holtzblatt and H. Beyer, "Contextual Design" (read in summary).

## Revisions

- 2026-12-04: first version.
- 2026-12-04: after the first pictures of the layout (54 real documents, 500 synthetic). Types
  are told apart by the list's own glyphs inside neutral nodes, not by seven shapes in seven
  inks: seven hues read as decoration and needed a legend. The layout held at 54: regions by
  unit, the three approval decisions found at once; the centre around the busiest work is
  dense and small units sit far out, to be tuned once it is seen moving.
- 2026-12-05: after using the tab in the installed app on a folder a real agent read (49
  documents, 84 links). The layout is no longer a force layout: at fit the centre was a
  tangle and lines ran across the whole map, so documents are now placed by stress over the
  links with an anchor per unit (crossings 113 to 52, no line longer than 0.35 of the
  diagonal); above 100 bodies units are laid out first and placed as discs, because
  whole-folder stress melts units into one ball from about 200 documents. The aim of a
  third shorter mean line was not met (10 to 15 percent): rooms sized by title width set a
  floor. The panel gained every connected document as a row that walks there, because it
  showed two of a node's nine lines; fit, in and out became visible tiles; "Open in
  Organization" opens that document (`document=<slug>`).
- 2026-12-05: after an independent review before the first merge. Slices 1 to 4 merge
  first and prove acceptance criteria 1 to 5 and 8; criteria 6 and 7 belong to slice 5
  (making by hand), whose Rust rules are built and whose forms follow. The review found the
  layout failing on the two commonest early folders: one with no documents (a panic, shown
  as a failed read) and one whose documents have no link between them (every position not
  a number, which then broke every later read of the session). Both are laid out now, the
  command neither sends nor accepts a position that is not a finite number, and a folder
  lands on Map only when a document carries one of the seven types. A failed read shows one
  sentence and Read again, not the reason: the read drops it, as the list's does. Far out,
  where every node is a dot, only units, the hovered, the selected and its neighbours are
  named.
- 2026-12-05: slice 5, making by hand, is built; it proves acceptance criteria 6 and 7. What
  the plan did not say and the build decided: the sentence is at most the 200 characters a
  quote may hold (a longer one could never pass the judge) and a title at most 120; a title
  a document of the same type already carries is refused and the form offers that document;
  a relation is offered as a sentence, never by its name; the map gained a header for Add;
  a press on the ring without a drag starts the same pick-a-target state as the panel's
  button; a refusal is said in words beside its field, with the code in small text only for
  a judge refusal or one the app does not know. Receipts for Undo live in memory: after a
  restart a hand write is undone by editing the files. Not checked: any of it against the
  real commands in the installed app before merge; the forms ran against a stubbed bridge
  and the commands against their own tests.
- 2026-12-05: one independent review of making by hand found eleven faults, none blocking,
  all fixed before merge: a note name a document already cites is not given again; a
  refused write or Undo drops the marks it made; Undo of a relation survives later entries
  in the read log and a new hand write withdraws the earlier toast's Undo; a failed
  take-back keeps the note its claim cites; Undo of a new document is refused while another
  document links to it (`organization-hand-undo-linked`); notes are read through the
  folder's confined, bounded reader; keyboard Draw relation lands on a document that can be
  joined; the form counts a sentence as the rule does; an open form closes when another
  folder opens. Left as it is and said in the feature document: the last hand write's Undo
  lives while the Map stays open, and a document or note made by hand is marked as the
  app's own only after the command returns. In Korean copy a thing on this map is a
  document, by the vocabulary contract.
- 2026-12-05: making by hand used in the installed app on a Korean folder. Two faults. The
  new document's form opened with the focus still on Add (the name was focused while the
  form was hidden for placement), so the first keystroke went nowhere; the name now takes
  the focus once the form is placed. A Korean title named its file `role-2026-12-05`,
  which says nothing in the folder or in Git; a slug now keeps the title's words in the
  script they were typed in, and the dated name is left for a title with no letter or digit.
  Seen and left: only the last hand write can be undone, so a document made before a
  relation stays once the relation is undone, and the Map offers no way to delete it.
- 2026-12-05: the owner looked at the Map on a real Korean folder of 54 documents and 84
  lines and found it dizzying and hard to read, and said nothing had a basis for its size.
  Counted at rest at 1440 by 900 before the change: 79 of 84 lines patterned, 16 titles a
  line visibly ran through, the smallest glyph 7 pixels, marks 13 to 21 pixels across. Now a
  line at rest is one thin quiet stroke whatever its basis, and the pattern belongs to lit
  lines, cross-fading in and out; this overturns "its style is its basis" for lines at rest.
  Titles stand on the map's own ground in three steps (units strongest), a mark's outline
  names one of three families and its size one step per doubling of its lines (19 to 38
  pixels across, the smallest glyph 12), the room a document keeps rises to
  18 + 4·√degree, a pressed document names every lit line that has room, and the camera
  glides a pressed document and its neighbours clear of the panel. Dissent: the whole map no
  longer shows at a glance how much of it is hearsay; the basis waits for a press or a
  hover. Falsifier: if a person reading a folder asks how much of the map rests on what
  someone said, or presses document after document to find the said lines, the basis
  returns at rest in a form that does not shimmer (one quiet ink step for said, say). Line
  pairs that cross went from 55 to 61 with the larger room; the layout was not asked to
  change.
- 2026-12-05: titles at rest. The largest marks went unnamed (most-connected first left a
  unit and a hub without room) and two titles could touch and read as one. Room now goes by
  what matters (a unit, the top size step, a signal, the rest; larger step first), each title
  tries eight places around its mark (a title that matters, a second ring a line out), and
  every word keeps a third of a line clear of others and of marks. On the 54-document folder
  at 1440 by 900: units and top-step documents without a title 0, title pairs closer than the
  gap 0, titles over another mark 0, titles drawn 44 to 51. One past-due decision in the
  densest knot stays unnamed: a unit's and two hubs' titles and three marks hold every place.
  Falsifier: a capture where a quiet title holds the place a unit, hub or signalled title
  needed.
- 2026-12-05: the owner looked at a document's panel on a real Korean folder and found it
  dizzying and hard to read. A commitment with five relations printed six blocks of four
  lines, the same source sentence five times, every block at one weight, a state as its
  raw word, a replaced answer as fully as the standing one, and Connected repeating every
  leaving line. The panel is now short and core first: one table of the standing answers
  (the relation's name in a quiet column, a linking answer as the button that walks to its
  document, an answer set aside only counted as "1 earlier"), Arrives here for the lines
  arriving, and each source sentence once, newest first, at most three, with the rows it
  backs. Draw relation moved to the footer beside Open in Organization, so the content is
  what the eye meets first. On the stubbed Korean commitment the panel went from 52 text
  lines to 27, and its sentence from five prints to one.
- 2026-12-19: status set to historical. Built: /organization-map route and organization_map.rs; revised after the owner's look 2026-12-05.
- 2027-01-02: a folder whose units the map could not name opens as one sheet of names (`docs/features/organization.md`, A large organization). At 200 made-up units the free map drew 122 pairs of names over each other at 1728 by 1085 and 374 at 1040 by 720; the sheet draws none at either.
