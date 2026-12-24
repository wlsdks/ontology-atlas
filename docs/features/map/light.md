---
title: Light
doc_type: feature
status: current
area: map
routes: [/topology]
---

# Light

The map lights a relation while something is happening on it, then settles back
to its static ink. The light runs along the relation's own line, never across
empty space, and only in the Flat view. With nothing happening, the
map draws no frame. Under reduced motion there is no light at all; the reveal's
ink and the static glow under the focused concept carry the same facts.

Technical contract: `src/widgets/ontology-map/light/README.md`. Values:
`pnpm design:tokens -- --prefix=--map-light`; the rule is `docs/DESIGN-SYSTEM.md`,
"Signature motion".

## Focus

Selecting a concept (click, keyboard or search) sends one light along each
relation the map draws for it, at most 48, directional relations first, then
the better-evidenced ones. A directional relation lights from its source to its
target, so a relation pointing at the selected concept arrives at it; a
symmetric one lights outward from the selected concept. The light rides the
front of the relation's reveal and never runs ahead of the ink, at 1100 px/s
between 180 and 420 ms per relation. A neighbour the light reaches blooms once
and fades; the selected concept keeps its own glow. Selecting another concept
replaces the light; clearing the selection ends it. A selection that was already
there when the map opened, such as a deep link, does not light.

The Flat graph's selection is the one exception to source-to-target: its lines
answer "if I touch this, what moves?", so once they have drawn, each carries
one light from what is needed toward what needs it, and from the selection
outward along a related line. Its lines already end at the discs, so it adds
no arrival bloom and the whole selection rests within 900 ms.

A relation a save has just added to the open Flat map carries one light from its
source to its target once it is drawn, at most four of one save. It adds no
arrival bloom, and choosing a concept ends it.

The branch map ends the travelling light at the drawn connection port. It
omits the broad arrival bloom so a domain card's text and surface stay clear.
The travelling head fades at the port on the existing arrival clock.

## Path

When a path between two concepts is found, its relations light hop by hop in
the walk's order, each stop blooms, and the whole path finishes within 1.2
seconds. The path's static ink remains afterwards. Each relation lights in its
own direction, as it does for a selection: when the walk crosses a directional
relation backwards, that hop keeps its place in the sequence and still lights
from the relation's source to its target, and the stop it leads to blooms when
the hop is due. Outside the Flat graph's selection, a travelling light on a directional
relation means one thing: from its source to its target.

The path lights on the frame it appears, so picking a source and then a target
lights it at once. A path that appears while a concept is selected, or while
the trail lens is on, is held back and does not light later, and neither does a
path that was already there when the map opened.
