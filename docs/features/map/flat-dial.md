---
title: Flat dial
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Flat dial

## Domain graph

The full Flat map is a force graph lit by domain. Flat answers "if I touch
this, what moves?": at rest it shows territory and which domains lean on which,
and pointing lights the reach.
Each domain is a pool of soft, edgeless light, with a crisp disc and a lit core
at its centre. Its capabilities sit around it as smaller discs, sized by the
square root of their element count. Their elements surround them as dots. The
map rests achromatic: every mark takes the neutral ink `--map-graph-name` at
`--map-graph-rest-hue` of it, and no disc glows. Colour belongs to attention —
the domain the pointer or the selection sits in takes the project's ink
`--map-graph-project`, its lit set paints at full strength and glows, and the
lit lines carry their two directional inks. So the only colours on this canvas
name whose domain a mark is in, which way a relation runs and what is to review. The tint rides
the same clock as the light: it waits out the hover intent, so a sweep tints
nothing, and fades back as the picture leaves. The project sits
at the hub as a disc no larger than a domain's, in the neutral ink a domain has, so
indigo only ever marks a choice; its spokes to the domains draw only while the project
itself is pointed at or selected, because place and name already say what it
contains. Domain names are large, bold and horizontal,
with a quieter caption naming the domain's reach in partner domains, "Depends on
1 · Used by 3" (a zero side left out, figures aligned as table columns), or "No
dependency with another domain" when it has none either way; how many of its
members are to review, capabilities and elements, follows it, the count Neural's title gives. The INDEX and the detail panel keep the membership counts. Capability names are one weight lighter, in the secondary ink.
Concepts outside every domain sit together under one caption with their count.

The layout is deterministic: the domain order and positions come from
the folder's content and the free map's size alone, so a folder draws the same
picture however fast or in whatever batches its files were read, whichever map
showed before it, and whether the product font arrived before or after the
read. The app's Rust layout (the `map-layout` crate) places them; while it
works the map drawn before stays on screen, and only a fully placed picture
replaces it. When an arrangement fails or runs out of time, the map keeps what it
drew and a notice in the free map offers Arrange again; when the layout gave
only its seeded placement and nothing was drawn yet, that placement is drawn
under the notice. ForceAtlas2
places domains around the hub, each
sized by the footprint its capabilities and elements need. A second pass places
each domain's capabilities with partner domains as weak far anchors, so a
capability leans toward the domains it depends on yet stays nearer its own
domain than any other. A domain title is a
fixed size on screen, so on a crowded overview the circle it reserves outgrows
the member star. The star then spreads into that circle as a fan that leaves
the title's wedge open, each member keeping its order around the domain, when
the fan still ends inside the circle; a star too large for it stays gathered
on its domain rather than crowding its neighbours. Where the zoom leaves a
domain's capability discs less room than their size, the whole star's discs
shrink together until the tightest pair stands apart, down to plain dots, so a
crowded domain reads as separate marks and never as one smear; they grow back
as the zoom opens. Concepts outside every domain shrink the same way, and an
element dot never takes more of the pitch to its neighbour than leaves them apart. When the
free map is too small for every title block, or the name rows alone would show
the picture clearly larger, the layout is fitted to the name rows and the
captions rest: a resting caption draws only what is to review, and a pointed-at or
selected domain shows its whole caption; the resting lines, the scope line and
the key still state the connections. A rebuild that keeps remembered
positions keeps captions at rest; where they are shown, they rest with the first new domain that has
the names and captions take half the window, about where a folder opens with them at rest. The hub reserves the circle
its name and caption lines take, in screen pixels too. The clusters then spread to the overview's aspect, so
the first fit fills the free map. Concepts outside every domain sit in an
empty corner. Every domain and capability keeps a disc and a pick target,
whether or not its name has room, and a pointer inside a disc picks that disc
even where an element dot is drawn over it. An element dot answers the pointer
once it is drawn, ahead of a name but only outside every disc. A disc or dot
drawn smaller than `--map-graph-pick-min-px` keeps its size but answers within
that radius of its centre when no drawn mark or name is under the pointer; the
nearest centre wins where two such areas overlap. A concept outside an open lens draws nothing and answers nothing.

A name, with its caption or count line, is not drawn where any of its lines
would reach under the chrome over the map: a side panel (out to the canvas
edge, so the gap beside the rail counts), the key's row, or a control in the
tool row. A pass-through slot counts only for the panel it holds: below INDEX's
last row its empty column hides no name. A capability whose own side runs under
the chrome takes another of its one-line sides that stands inside the free map
clear of every drawn mark and name, so zooming in beside a panel moves a name
rather than dropping it. The selection's own name and count line always draw, however it was
selected: the camera framed them, and they are what the reader chose. Admission
runs per zoom step in world space, so this is judged as the frame draws, against
boxes measured whenever the camera measures the panels.

Names are admitted per zoom step without collision: the project, every domain
block, then capabilities by dependency degree, then element names once
elements are far enough apart. A resting capability's name tries beside its
disc, then under and over it; with none clear it slides half a row up or down
beside the disc, but only once every name has had its own row, and off every row
side a larger capability still unnamed could take in the step it slides in. A folded
star slides none of its names past a larger one of its own left unnamed. A
smaller name whose only row side a slid name covers may wait for a later step.
Zooming in keeps a resting name on the side the
step below gave it, and drops it only where no side is clear of another name,
as when its dot passes under a domain title; it never overprints to stay.
Names are held apart from one another at both ends of the zoom step and its
centre, and off the row the project's caption takes. A star whose discs have shrunk for crowding names at rest only its two
most connected capabilities, and a crowded group outside every domain names
none; pointing at the domain or zooming until its discs stand apart names the
rest. Selecting a capability opens its elements: where the zoom shows them
closer than `--map-graph-element-name-spacing-px` or under the selection ring,
they fan round the disc at that spacing, below the wedge its name and reach
line take, and close smoothly back to their own places as the zoom nears
showing them apart. Each fanned element hangs on one straight spoke in the
capability's hue at `--map-graph-fan-spoke-alpha`; the spoke gains weight with
the zoom up to `--map-graph-fan-spoke-max-px`, and a relation between the
capability and its own fanned element runs straight along that spoke as a
hair, so an element the capability also depends on reads brighter than one it
only contains. The fan slides
along its arc to the nearest place where no dot stands on a line leaving the
capability; that place is chosen once per layout, so the fan holds it through
every zoom, and a half-closed dot swings round the ring instead of cutting
across it. A fanned name sits on the side away from the capability, on its
row or one row off with a leader, keeps off every fanned dot, and may cross a
disc the selection has sunk but none still lit. An element of a pointed capability is named only once its
dot stands a name gap clear of that capability's disc: beside a dot the disc
hides, a name points at nothing. No lit element name
that yields falls back to a side over a disc. A selected concept,
with its count line, is placed before every other name and always named, then
the far ends of its lines and the lit capabilities, then lit element names. A
forced name keeps off every domain title when any placement can, and under a
lit picture, unless it is the selection or the agent's focus, keeps to the sides
clear of title blocks when any is and is left out when each of those would
print within one name pad of another concept's name, unless it ends one of a
selection's lines. That end is always named wherever the free map shows it, for a
selection with at most 40 ends: with
no clear place beside its mark it takes the nearest clear one two to eight rows
off it, tied to the mark by a leader, neither of them near the selection's ring;
and an element's dot that its capability's disc covers comes out over the disc
while it ends such a line. A lit
element name also keeps the selected title gap
from every domain title, prefers a side clear of every disc, never sits on the
selection's ring, and one with no side clear of names and the ring is left out
rather than overprinted, unless it ends one of the selection's lines. Under a lit picture a lit name tries its
sides in a fixed order (right, left, below, above) and takes the first that no
lit line crosses and no other name or disc occupies. A selection's far end has
four more sides after those, one row above or below its mark to the right or
left; a name set there draws a hairline back to its mark
(`--map-graph-name-leader-alpha` of the name's ink), so a tight member star
names more of its ends without a name leaving its mark unexplained. Where every free side is
crossed, the name keeps the first free side and draws on a backing: a
rounded veil of the canvas ground just around its glyphs, translucent enough
that the domain light beneath dims rather than being cut out, and opaque
enough that no line reads through the glyphs;
a lit domain name a line crosses is backed the same way, and so is the one of
the chosen concept's own domain over a dot. A lit name already drawn keeps the
side it stands on while the camera zooms, also past the zoom element names
begin at, until another name, a title, a leader, a disc's own place, a panel
or the edge of the map takes it: over a lit line or an element's dot it draws
on its backing instead of moving, since a name that changes side is all but
gone for a moment. The chosen concept's own name gives its place to less still:
another capability's disc glides aside from it, out by the nearest edge that
brings it no nearer the chosen mark, with the name on its backing while the disc
passes, and the project's title, faint while a concept is chosen, goes while it
would stand there. So the sides a zoom shows follow from the zoom before it. A
zoom step may have one answer on the way in and another on the way out, and
keeps both, at most two. So zooming back and forth places nothing anew from the
fourth time on in the vaults measured, this repository's and one of about 600
concepts; in one of about 3,000 some steps are still placed again. A step with
no side for a lit name passes on the one it had, and once nothing is lit no name
holds a side, so the same choice is framed the same way again.
Placement is checked against each lit line's drawn curve over the whole zoom
step, so the result holds at any zoom inside the step, and costs O(lit names ×
lit lines).

Decision `9cc79e76-48db-4606-9376-c050cb690221` and the branch records it
built on are overturned by decision `38e33f2e-dd02-4874-bd5f-2b1b5891072e`. Scoped
realms still draw domain branches.

## Several projects in one folder

A folder with one project draws as described above. With two or more, each project has its own
ground, so whose a domain is reads from where it stands:

- **Order.** The project holding the most concepts is the main one and stands in the middle; two
  that hold as many are ordered by id. The choice is made as the folder is opened and held while it
  stays open: a save that makes another project the fullest swaps nothing and moves nothing. It is
  made again when the folder is next opened or when that project leaves.
- **Grounds.** A main project with at least two thirds of the concepts is laid out as it is alone.
  The others stand beside it across an empty channel of at most `--map-graph-project-channel-px`:
  each project of three or more domains on a ground of its own, to the right or below, and the
  small ones, with every large one after the twelfth, together in one block of as many columns as
  show the map largest, their marks in line. Two projects of a row keep the whole channel where
  domains stand at the sides of their marks; other neighbours keep
  `--map-graph-project-block-air-px`. Where no zoom gives every name its room, a smaller fit is
  taken when it shows the map clearly larger, and names that would meet are left out as anywhere
  on this map. Domains no project holds stand last, their captions opening with "In no project".
- **Names.** Every mark is an obstacle to every name but its own. Projects' names go down first:
  above, below, right or left of the mark, then a little off it with a hairline to the mark, each
  at the first clear place. A small "Project" caption stands with a name where it fits, and an empty
  project's adds "No domains yet"; a caption goes before a name does. A domain's name then takes the
  first clear side of below, above, right and left; failing those, a corner of its mark or a place
  between a side and a corner, then any of these one name row farther out, each only where the name
  stands nearer to its own mark than to any other domain's or project's mark or name. Capabilities' names take
  what is left. A name with no clear place is left out: its mark stays, and pointing at it, choosing it or zooming in brings the
  name back. Zooming in only adds names: up to 8 times the overview, a zoom shows no name the next
  closer one does not.
- **Smaller marks.** Where the whole picture has no room for a project's name between its mark and
  the nearest one, marks draw smaller, down to `--map-graph-shrink-min`, and grow with the zoom until
  they have their usual size.
- **Lines to the domains.** None rests while the main project holds two thirds. Otherwise a thin
  neutral line joins each project to its domains. A domain two projects list is drawn once, with
  the project that holds it, and a slightly stronger line joins the other. The key names the line
  only while one is drawn, and names the project and the domain apart.
- **Pointing and choosing.** A project lights its domains and their members and draws its lines;
  the rest sinks.
- **Saving.** Nothing on the map moves when a save adds or removes something, in any project, or
  gives a domain to another one: only what is new looks for room, and the camera moves to show it.
  A new capability takes the nearest clear place on its own domain's side; a new element takes a free
  place in its fan; a new domain goes where its forces put it, else to the clear place nearest its
  project's mark where its own project's marks are the nearest ones, and only a project shut in on
  every side sends it past the others; a new project fades in beside them all. What is new gets room
  for its name at one size, worked out from what the folder holds and the window and never from how
  wide the map stands, so a map written one save at a time stays about as large as the folder opens,
  or smaller (`projects/reserve.rs`). A project written over domains already on
  the map gets its mark in the nearest place to their middle that is clear of every disc and name at
  the size the whole map draws them. Where a place clear of the names is more than 96 px farther than
  one clear of the discs, the mark takes the nearer and its name stands on another side of it or
  waits for the zoom; were no way out of its domains clear, it would stand above the whole map. A
  domain that changes project
  stays where it is: the line to its mark says whose it is until the folder is opened again, which
  arranges it. A capability that changes domain goes to its new one. A project taken out fades where
  it stood. The room a removed concept leaves stays empty until the folder is opened again, when
  everything is placed anew; undoing the removal before then puts the concept back in that place
  while it is still clear, a project or a domain as a whole. The map remembers the last 4,000 it lost.
- **What may overlap then.** Names keep their size on screen, so when a save makes the open map
  show smaller, fewer of them have a clear place, and the channel between two projects looks
  narrower; the names left out come back with the zoom. A capability that gains many elements can reach into its neighbour's fan.
  No disc of one project covers another's, and what is new never lands on a project's mark. In a
  large folder a new capability can touch its own domain's disc or a neighbour's capability, as in a
  folder just opened. Marks keep their
  size on screen too: in a folder written one whole domain at a time, the domains placed first stand
  close for the map it becomes, and from about 30 domains (20 in a small window with the chat open)
  their discs overlap some of their own capabilities, and can touch the project's mark, in the
  overview until the map is zoomed in. Opening the folder
  again clears the overlaps.

Dependency lines pass beside every project's name and disc. Where two stand too close for a line to
have its air, it runs midway between them. Neural stands every project on a ring. The hex board
gives a folder's one project the centre tile; of several it draws none, since one would stand for all,
and its line of concepts without a tile leaves projects out. An opened area draws the one project around it.

## Scope readout

Above the map's bottom edge a key row draws a small sample beside each mark
on screen: every kind of concept (the project and a domain share the largest
ring in a folder of one project, then the capability's ring and the component's dot, since Flat draws all
round and tells them apart by size), the resting domain lines, and under a
selection only the line kinds that selection draws.

The bottom corner's scope line says one short thing: "Only the 8 widest dependency lines are drawn"
while the resting lines leave some domain pairs out, else how many dependencies the folder records,
or "Whole map · no dependency recorded yet". Pointing at it or focusing it shows the figures behind
it: all dependencies, those between domains, and the pairs drawn. The key names a mark only while the
map draws one: the amber ring for a concept to review, whichever reason put it among them, the
dashed circle for a capability not compared with its code, and how many concepts to review have no
mark here, a component or a document without a concept. Where nothing was compared it says in words
how many concepts could not be, since no circle is dashed then. A larger capability holds more components.
The figures come from the folder's files, not visible marks or zoom: the `depends_on` count and the
sum of the `domain_matrix` rows an agent gets for the folder (`readDependencyCensus`, counted once
per edge list from the map's own roll-up; `domain-flow-parity.contract.test.ts` binds both). A
recorded realm shows its known member count against the folder's concept total. An unknown subset has
no scope claim. Selection and an open dock make the line step aside. A synthetic performance
fixture is explicitly labeled and suppresses the unrelated sample introduction; its names
are not authored ontology data. The frame meter remains opt-in.

## What a line counts

A line between two domains counts the `depends_on` relations (a concept's `dependencies` or `depends_on`) whose ends resolve to those two domains: a domain is itself, a capability its domain, an element its capability's domain or the domain that holds it. The count is per direction and is the roll-up `tests/contract/analysis/domain-flow-parity.contract.test.ts` checks against fixture cases. Lines are counted aggregates, never bundles of individual relations.

At rest the `--map-graph-rest-budget` (8) directed domain pairs with the most
relations draw, ties in key order, so no pair left out has more relations than
one drawn. Each is the taper a pointed domain draws toward a domain it needs:
wide at the disc of the domain that depends, pointed at the disc of the domain it depends on, widening with the
count on the `--map-graph-line-taper-*` widths. They paint in the neutral ink
`--map-graph-name` at `--map-graph-rest-line-alpha`, which clears 3:1 on the
canvas, so the resting map stays achromatic. A folder with no dependency between
domains draws none. The key reads "Depends on · wider means more dependencies" and nothing
more; the corner's scope line says how many pairs the resting lines draw, from
`__atlasMap.dial().budget`, which reports the pairs drawn of all the directed pairs; pointing at a
domain still draws every one of its partners.

## Focus

Hovering or selecting lights a set and sinks everything else toward the
canvas. A domain lights itself, its members and every domain it needs or is
needed by; those domains light their own disc and name, not their members. A capability lights its
domain, its elements and every capability it needs, is needed by, relates to
or sits under (`broader`). An element lights itself, its capability and that
capability's domain, so it shows where it lives, and the far end of each of its
own lines; it does not light its capability's other lines. The project
sinks with the rest unless it is the focus. Resting lines give way while a set is lit. Names keep their places;
lit capability names join the admitted set.

The lit set arrives as a wave: the focus first, then the rest of the set in
order of distance from it, while everything else sinks. Each line draws from its
source end toward its target, landing as its far concept lights. A pointer that
rests on a concept for less than 80 ms lights nothing, so sweeping across the
map does not flicker. Pointing or selecting elsewhere moves straight from the
picture on screen to the new one: the old lines retract toward their source
while the new ones draw. Leaving (deselect, Escape, the pointer leaving) retracts
the lines and returns the rest picture faster than it arrived. After a selection's
lines have drawn, one small light runs once along each, from what is needed
toward what needs it, then the map rests and draws no frame. With reduced
motion every state lands at once and no light travels.

A hovered or selected capability or element draws only its own lines: the
relations it states itself, the same rows its detail panel lists
(`readConceptReach` and the map share `conceptLines`), one per far concept and
direction. A capability's elements' relations are not rolled up into it.

A selected capability, element or orphan also shows its impact: what a change
to it reaches, by the same breadth-first walk over `depends_on` that MCP
`impact` answers (`open_vault_reach`). Its own lines and lit set stay as
they are. Every concept that depends on it through others, at distance 2 or
more, lifts from the sink toward full ink: `--map-graph-impact-near` of the
way at distance 2, `--map-graph-impact-mid` at 3 and `--map-graph-impact-far`
beyond. Every `depends_on` relation the walk crosses one hop outward past
the selection's own lines draws as a "needed by" taper in `--map-graph-reach`,
narrower and fainter the farther its dependant lies. The impact arrives hop by
hop after the selection's own wave, `--motion-base` apart, every hop shortened
equally so the whole spread takes at most 1.2 s; with reduced motion it lands
at once. No light travels along these lines and they carry no exit tag or
caption. The camera frames only the selection's own lit set, so the impact
never moves it. While such a line draws, the key adds "Used by, indirectly". A
hover, the agent's focus, a domain and the project light no impact; hovering
another concept while a selection stands keeps the selection's impact.

- **Needs** (a directed relation from it): a filled taper, wide at the
  selection and pointed at what it needs, in `--map-graph-arc`.
- **Needed by** (a directed relation into it): the same taper, wide at the
  concept that needs it, in the warm `--map-graph-reach`.
- **Relates**: a dotted hairline. A pair that also depends draws only the
  dependency.
- **Broader** (`is_a`): a double hairline toward the broader concept.

Direction is the taper and kind the stroke pattern, so no reading rests on hue
alone. While the agent dock is open, each of the selection's own lines carries
a caption at its middle for every recorded relation it stands for, stacked
beside the line when there are several, each arrow the way its own relation
runs, off every disc, dot, name, exit tag and the project's hub. Where the
middle is taken, the caption of a line drawn whole slides along it to the clear
place nearest the middle, at most one row beside it; a line with no clear place
shows none. Every caption that fits at its middle is placed before any slides,
and at most 24 captions are drawn and 24 look along their lines in one frame, so
on a hub with hundreds of lines some lines that have room go without. A caption
holds its place from frame to frame while that place stays clear, through zoom
and pan, even once the middle frees. When something takes the place, the caption
fades out where it stood and comes in at a new one that has stayed clear for
120 ms, on the clock the names fade by; under reduced motion it changes at
once. A concept's line stands for its relations toward the far concept and the
symmetric ones back, so a dependency, an `is_a` and a `related_to` on one pair
all show; a domain's line stands for the domain's own `depends_on` relations on
the far domain and on its concepts, and its members' relations get none there.
A relation two lines stand for while the selection moves is captioned once.
Flat keeps painting the frame, so selecting with the dock open moves the star
exactly as with it closed. A recorded reason (`relation_notes`) does not reach
the map's edges yet, so lines carry no mark for it.

A lit line whose far end is gone from the free map, its centre under the panel
or past the edge, ends at an exit tag: that concept's name and an arrow, on the
edge the line leaves by. At rest each far end is named once, by its own disc
and name or by its tag in full, and the two change over in the map's own fade
time. The names on the free map come first, the selection's above all, and the
title of the domain that holds the selection counts among them. A tag
slides along its edge to stand clear of them and of the other tags, and its
line lands on it wherever it stands. A tag is drawn wherever its edge has a
clear place for it, and only there: without one the concept's disc stays, and
the line runs on to that disc while it is in sight, else it ends at the edge,
drawing back over the disc centre's first 24 px out of sight so it never jumps.
In one frame a tag moves no further than the camera did plus its own pace; one
whose place lies across the name, or is about to be taken by it, fades out
rather than going at once.

A hovered or selected domain draws its reach at domain level: the partner
domains its detail panel lists, one taper per partner and direction in the same
two inks, so a pair that depends both ways draws two tapers bowed apart. A
domain taper stands for every `depends_on` relation between the two domains in
that direction and widens with their count, from `--map-graph-line-taper-px` by
`--map-graph-line-taper-gain-px` per relation to `--map-graph-line-taper-max-px`,
the same screen width at every zoom. It runs from one domain's disc to the
other's, through its own member star, and ends nowhere else. It passes beside
the project's name and disc: where the usual bow would run through them it
bends just enough to clear them, on the side it already ran
(`flat-graph/line-bow.ts`), and every other name is cut out of the lines it
meets. A partner the camera cannot pan into view keeps its taper,
which runs off the edge toward it. The key names the two kinds as domains it
needs and domains that need it.

A selected capability, element or orphan grows to `--map-graph-selected-disc-px`
with one ring, and its name takes `--map-graph-selected-name-px` beside, below
or above it, at least `--map-graph-selected-title-gap-px` from every domain
title. A capability's or element's reach line sits
beneath in the secondary ink with figures aligned as table columns: the
detail panel's two directed totals, what it needs and what needs it (an `is_a`
line is drawn in its own style and counted by neither), a zero side left out. A selected domain's reach line takes
its caption's row under its name, in the same words, counting partner domains
joined by `depends_on` alone (`is_a` and `related_to` leave a domain's reach),
and equals the two domain counts its detail panel shows, so selecting changes
the row's ink, not its words. The layout keeps members clear of the wider
of the caption and that reach line, so the row never lands on a member. A partner domain's title that a lit
domain line would run through takes the side above its disc when no lit line
crosses that side and no disc sits under it, so the line meets the disc;
otherwise it stays below on a backing. While a
member is selected its domain's name steps down to the secondary ink. When a
click selects, or a selection arrives from outside the canvas (the explorer,
search or a link), the camera frames the selection, its domain disc and every lit
concept inside that domain, with every side their names may take (the selection's own on the side it
takes when every side cannot fit), inside the
free map (clear of the explorer, the detail panel, the tool row and the key)
and `--map-graph-frame-margin-px` from each of those edges. It weighs the names
by the frame's own admission, with the same disc sizes and the same zoom floor,
and each name starts on the side it has where it lands; one whose side is taken
at the zoom of the press starts, and stays, on another. When the whole lit
reach fits at the current zoom it frames the whole reach; far ends in other
domains otherwise may stay off screen. When the domain's lit set does not fit
it zooms out only as far as it needs and never below the opening fit. When the
framed view does not read clear, it zooms in about the selection, at most
`--map-graph-select-zoom-max-ratio` times the zoom of the click (for selections
made one after another with no pan or zoom between, the zoom of the first), never past the
zoom band's top, and only as far as the domain's lit set, its names on the
sides they take there, still fits and every far end the panned view showed in
the free map stays there. Within that range it takes the smallest zoom
that reads best, judged in order: no two lit names in the domain overlap and
none sits on a lit disc; the selection's ring keeps
`--map-graph-selected-disc-gap-px` from its domain disc; the most concepts in
the domain named. An element's picture is its lines, whether a capability or a domain holds it, so it zooms in only while
every far end, named, still fits, and only until its own name stands clear of
the names and discs beside it; when the far ends do not fit at the current zoom
it keeps that zoom. A domain selection frames its own star: its disc, its name
and count line, its member capabilities and their elements, inside the free map by
the frame margin. Partner domains do not drive the frame and may leave the
view; their lines still draw. It zooms in until that star fills the free map,
without the ratio cap the other selections keep, and stops earlier only when its
two closest member capabilities already stand `--map-graph-domain-apart-max-px`
apart, so a domain of two members does not fill the map with them. The width
the star leaves goes to its member capabilities' one-line names, each on the
side facing away from the domain, whole names from the shortest while the width
lasts: a star opened by the free map's edge pans off it until those names fit,
and the names never lower the zoom. The star's
marks open with the room they get: each mark and its nearest neighbour share
`--map-graph-open-fill` of the distance between them in proportion to their
largest open radii (`--map-graph-cap-open-max-px`, `--map-graph-element-open-max-px`),
so few members draw large and many draw smaller, none overlap, and a press
reaches as far as the drawn radius. A selected capability's fanned elements open
the same way. A radius moves toward that room from the radius and the
speed it last drew: a critically damped step that gathers and sheds speed over
`--motion-fast` and never exceeds `--map-graph-mark-px-per-ms`, and a frame later
than two 60 Hz frames moves it only as far as such a frame would. Opening,
pressing a member, deselecting and pressing another domain mid-move therefore
show no jump in size, and an element dot fades as its own capability's disc grows
over it. An opened domain star names its members, the one with the fewest
free sides first: each takes a side clear of every other name, every disc not
its own and every dot the star has grown, inside the free map by the frame
margin. The sides are beside the disc, half a row up or down, and below or
above it, where the name may also end at the disc's right edge or start at its
left. A member keeps the side it stands on by the rule of every lit name. A
member with no clear side takes one that crosses only the star's dots and
draws on a backing; a member with neither goes unnamed and the detail panel
still lists it. At least four members in five are named at rest; which one goes
unnamed can differ between loads, because a zoom step's resting names are
seeded from the steps the camera passed. A domain's caption rows rank lowest
and give way to any disc. While marks grow, names draw by rank (titles and the
selection's name, the far ends of its lines, capabilities, elements, caption
rows), and a name is drawn only where the painted frame leaves it clear of
every disc not its own, every grown dot and every name drawn before it:
crossed, its ink falls at once and returns when the two part. A name that changes
side, or gives up its selected size, is all but gone from the one place before it
shows in the other. The selection's own name row stays and draws on its backing in any frame a grown dot crosses
it, and so does an open star's member name, as its side would be backed had
the zoom step judged that dot where the frame draws it. A name keeps the
backing it drew while a grown dot stays within its pad, and while its ink runs
out, so a zoom step never takes a backing from a name a dot still crosses. A zoom
that reads no better than the view the click left is never taken, and one under a
sample step is taken only when it reads clear or betters one of the first two
judgments, so a click on a capability or an element stays a small move,
the rest of the map stays in view (a domain's zoom is the exception: it is
taken for its members and may leave its partners outside), and framing the
landed view again moves nothing. The fit bisects
eight times and the search samples eight zooms per octave, then bisects four
times: at most one name admission per zoom step. The
move is the least pan that frames. A move that zooms eases the zoom in log space
on a sine curve and the pan on the same curve, for `--motion-slow` per octave of
zoom and at most twice that; a pure pan is one slide on the canvas spring. A
second selection mid-move retargets it from where the camera is,
and a press or drag stops it at once. Deselecting returns the camera to where it
was before the first selection of the chain, unless the reader has panned or
zoomed since; a chain that began on the overview fit returns to the fit of the
free map as it is by then, so a dock opened or closed under the selection does
not leave the overview at its old size, and a selection a deep link arrived on
returns to the overview. Opening or closing the dock or the INDEX while a
concept is selected runs no overview fit: the selection keeps its camera, and a
move already in flight keeps its motion and only changes its destination. An
arrow-key walk recentres as it goes and is one chain too: letting go after it
returns to the view before the first key.

## Zoom

Discs grow gently with zoom up to `--map-graph-growth-max`, while names keep
their type size. Element dots appear once they are far enough apart. A name
omitted from a crowded overview does not remove its concept. Zoom, pan,
selection, search and the navigator reach every authored concept.

## Lenses and realms

Meaning and relation inspection draw the graph as context under their lens.
Scoped domain and capability views reuse branch marks with actual kinds;
smaller scopes use a containment tree. The labelled Full map return restores
the selected root.

## Memory and first read

Within a session everything already on the map keeps its place across rebuilds, in a
window of another size too. A new concept takes a free place inside its own domain's
ground, or beside the concepts outside every domain, clear of the marks and, where
there is room, of the names already drawn. Two things still move: a concept that changes
domain goes to its new one, and one that loses its domain goes to those outside every
domain. A domain written in no project under one that already had domains on the map goes to it once
that project's list names it, however many saves come between. A project whose own file, or first
list, comes after its domains moves none of them: its mark takes its place among them. What moves
travels from where it was last drawn, nothing else stirs, and the next change turns it from there; reduced motion places everything at once.

When a save leaves a domain with no free place, so that a new concept overlaps another or
stands nearer another domain, that domain alone is laid out again once, gliding over `--motion-slow`. It waits until
no agent's turn runs and the person has not touched the map for 600 ms, and no other
domain moves (`crowded-settle.ts`). A save overtaken by the next one before it was drawn still
counts.

A camera at rest on the whole map stays as it is while the changed map still fits the
window, and fits it again only when something would leave it, or when so much was removed
that a fit would show what is left at twice the size or more. Any other camera, the
selection and the keyboard focus stay as they were. Opening another folder clears this
memory.

## What a save brings while the map is open

A save shows itself the same way whoever made it, an agent or the person's own editor:

- **A new concept** grows out of its domain. A teal line leaves the domain, the disc lands
  at its end, and then its name comes. Line, disc and name turn to the map's own greys two
  seconds after the save; a concept an agent's turn changed keeps its teal mark, as before.
- **Several concepts in one save** arrive as one wave whose last starts within 600 ms.
- **A new relation** is drawn from its source to its target and one light runs along it
  ([`light.md`](light.md)). Four relations of a save draw themselves; the rest stand whole.
- **A removed concept** leaves a dashed teal outline and its name struck through, a removed
  relation a dashed line. Both are gone two seconds later, or as soon as another folder is
  opened, and no other name takes that room before then. A concept another file still lists stays on the map.
- **A new component too small to draw at this zoom** shows as a teal rim on its capability.

Nothing plays when a folder opens or the map is returned to: what was saved meanwhile stands
in its place. Reduced motion shows every end state at once and then removes the colour.
A machine that falls behind gives up the light first, then the wave. The map paints no frame
once the last colour has gone (`flat-graph/arrival/`).

The map waits for the name font before its first frame, at most one second,
because names size the layout: a map drawn in the fallback face would be laid
out again when the font arrived and move every mark it had just shown.

The first time a folder opens in a session, the map assembles once, within
about 700 ms: domains leave the project, each domain's capabilities grow out
of it nearest first, element dots follow, and each name fades in once its mark
has landed. Each domain's light travels with it. Returning to the map from
another screen shows the settled picture at once, and any press lands the
assembly immediately.

## Evidence

Evidence state stays attached to real concepts. Stale members carry an amber
pip, and a domain caption counts them. A concept with unknown evidence draws a
dashed hollow disc. When evidence has not been measured, the canvas draws no caption for it: the
map's recheck line says code is not compared yet and offers to connect the code folder
([`canvas.md`](canvas.md)).

## Performance bars

A settled map draws no frames. Cluster light and the lit set's glows are cached
sprites, the sunk inks are pre-mixed, and paths are grouped by ink, so a
frame's canvas calls grow with the drawn discs and names rather than the
folder. Mark objects are reused across frames. Level of detail for 2,000- and
10,000-concept folders is not yet tuned.

## Hand-off to an agent

What the graph draws, an agent can ask for:

- `query_ontology({operation:"project_map", project})`: the domains the lines join.
- `query_ontology({operation:"blast_radius", slug, direction:"incoming"})`: what a focused capability is used by, the warm tapers.

The overview fits the graph into the free map, whose top sits below the tool
row and any band beneath it. The first fit, the fit tile and closing an
inspector use that overview framing.
