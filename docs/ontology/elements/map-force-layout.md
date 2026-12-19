---
uid: 103c2acf-7f96-4674-a3e5-84f88a071232
slug: elements/map-force-layout
kind: element
title: Map force layout
display_en: Map force layout
display_ko: 지도 힘 배치
domain: domains/human-workbench
path: src/widgets/ontology-map/interaction/drag-relaxation/force-simulation.ts
created_by: "agent:claude-code"
---

Moves the concepts around a dragged one so they make room for it, by simulating attraction and repulsion from the places the map already gave them.

Only the nearest 512 concepts of the neighbourhood move, by relations walked and then by id; the rest stand still (`src/widgets/ontology-map/interaction/drag-relaxation/bounded-scope.ts`).

## Includes
- Holding the dragged concept under the hand, relaxing the others a little each frame, and answering where they stand.

## Excludes
- Arranging the map: the Rust `map-layout` crate places every concept, and this starts from its places.
- The neighbour tug and the overlap pass, which the frame loop runs after it.
- Drawing anything, and persisting positions.

## Uncertainty
- Read and rewritten 2026-12-19; measured in headless Chromium, not in the installed app.
