---
title: Unknowns
doc_type: feature
status: current
area: map
routes: [/unknowns]
---

# Unknowns

Unknowns is the rail destination for what the open folder's concept
documents record as not known: the lines in each document's Uncertainty
section (or Open questions, Unknowns, Not checked, Confidence). It sits
directly after Wiki on the rail, with a question mark in a circle, and
`g q` goes to it. The plan, its later slices and their acceptance criteria
live in [the spec](../specs/2026-12-04-unknowns-destination.md); this page
describes what ships today: the destination's door, before any reading.

## Where it appears

- The rail shows it for a folder that has a map, and for an empty folder or
  none, as it does every destination. A folder holding only wiki pages leaves
  it off, since it reads concept documents.
- It is not one of the destinations the installed app keeps before a folder
  is open (Wiki, Agents, Changes, Workshop), and not on the bottom bar below
  `lg`.
- A plain browser opens no folder, so at this address it shows the page that
  says the app is needed, as every app address does.

## What the page shows

- **No folder open:** the open-a-folder stage, titled with the page's lede.
- **A folder open:** the header, the lede "What this folder's documents say
  they do not know.", and a stage saying the documents record nothing
  unknown. No reader exists yet, so every folder shows this.

The rail row accepts a count (`unknownsCount`) and no caller passes one yet.

## Not yet

The reader, the three figures, the list, the agent turns that settle lines or
record an answer, and the rail count are the spec's next slice.
