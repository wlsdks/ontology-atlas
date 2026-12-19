---
repeated_fixes_schema: repeated-fixes/v1
title: "Names on the map are printed over each other, over dots or under panels"
fixes:
  - "5be9af60e21d8e9a4e84920cd0c64c0a449e9323"
  - "180148f65586df210f3c005f9fe484146793b1a1"
  - "a361ef4f96e9f9efa1fc21674bc1a4e1bd307367"
  - "5005bec8d3d65c20a60a5786e3a0ddd8a0f3048a"
  - "7dc0b1a5747f4e96c69545a744f4117af0b14711"
  - "4b75a27a8b21b7e37e1c741f37f9f359ce774940"
  - "d4466dacdb8cfbfea4ab19922babf3f25c4d9f52"
  - "fde9e3fde99dbaeba907534b5325dd00129f5ed9"
  - "3a55871b06823faf841cb2c6900e90dc7135be02"
  - "a210f69234c7ccbb2e5707443163d75eb5a03fc9"
  - "997af25c46389b304dff62728fee126b293e8b6e"
  - "20cc135648a07d3d0ce0ecae4c9053d0d5b64e65"
  - "8c1381717c7c3ab01130874402ff319df23644fb"
  - "9890767f283f895fbac837297baae2b768f00a38"
  - "6533d4b6aa20eb977bcfd21372c5e250bfcf1bd6"
  - "aad865907796ad316a63a0afd1a7a48b736277b6"
  - "8310db5a66cfc0c58e5b195ba512ba8598b1a495"
  - "4a867ed4ca9d4e4aed72617ffaa385ef94dad793"
---
## What went wrong
On the Ontology map a name must find a free place among dots, lines, other names and the panels at the sides. Again and again some kind of thing was missing from the list of what a name must avoid. The name was then unreadable or half hidden.

Each repair added one more thing to avoid: rings, lines, titles, side panels, the key, the tool row. The next new drawing brought the next gap. The names are what most people read first on the map.

## Why nothing stopped it
A browser test does check that no two names touch. It looks at one picture: the map at rest, on the sample folder, with nothing selected. Most of these faults appear with a concept selected, a panel open, a narrow window or a larger folder. That test is also named only for changes to the two main files that place names, not for the views that place names by rules of their own.

Newer tests cover the flat view with a selection and check the key, the panels and the tool row. Each view of the map still has its own rules, and I found no single test that tries every view with every panel open.

## Each time
- 5be9af60e21d8e9a4e84920cd0c64c0a449e9323 Names were printed across the ring that marks a changed neighbour.
- 180148f65586df210f3c005f9fe484146793b1a1 A line ran through the middle of the project's name.
- a361ef4f96e9f9efa1fc21674bc1a4e1bd307367 Lines also ran through the names of the domains, which the repair before had left out.
- 5005bec8d3d65c20a60a5786e3a0ddd8a0f3048a In the territories view, counts and titles were drawn on other names or outside the free part of the map.
- 7dc0b1a5747f4e96c69545a744f4117af0b14711 In the flat view, names ended up half hidden under the side panels.
- 4b75a27a8b21b7e37e1c741f37f9f359ce774940 In the flat view, names slid under the key and the tool row.
- d4466dacdb8cfbfea4ab19922babf3f25c4d9f52 In a small window the project's name was printed over a line of a domain's title.
- fde9e3fde99dbaeba907534b5325dd00129f5ed9 With a concept selected, two names with no free side were printed over each other.
- 3a55871b06823faf841cb2c6900e90dc7135be02 Names of elements were printed across the disc and ring of their own capability.
- a210f69234c7ccbb2e5707443163d75eb5a03fc9 In the neural view a title was pushed onto its neighbour, because the map still kept room for a list that had folded away.
- 997af25c46389b304dff62728fee126b293e8b6e The line under a domain's name could be printed across another concept's dot.
- 20cc135648a07d3d0ce0ecae4c9053d0d5b64e65 The ring of a selected element was drawn over its capability's disc.
- 8c1381717c7c3ab01130874402ff319df23644fb A name gliding to its place passed over a disc in full strength.
- 9890767f283f895fbac837297baae2b768f00a38 Names beside the concept list vanished while zooming, because empty room below the list counted as a panel.
- 6533d4b6aa20eb977bcfd21372c5e250bfcf1bd6 A new name rose over an old one that had not yet faded.
- aad865907796ad316a63a0afd1a7a48b736277b6 The ring of a selected concept touched its own name.
- 8310db5a66cfc0c58e5b195ba512ba8598b1a495 On the Organization map, the title of an opened document lay cut under its panel.
- 4a867ed4ca9d4e4aed72617ffaa385ef94dad793 A tag for a neighbour under the panel was printed over the selected concept's name.

## Since then
- 2026-12-19: The browser test for names that touch is still named for the same two files only, and the daily full browser run leaves it out. So it runs even less often than the text above suggests.
