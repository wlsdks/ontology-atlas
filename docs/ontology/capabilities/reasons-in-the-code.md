---
uid: 5a7c374c-6d87-432e-a249-0e93de8ea4cc
slug: capabilities/reasons-in-the-code
kind: capability
title: Reasons in the code
display_en: Reasons in the code
display_ko: 코드에 남은 이유
domain: domains/human-workbench
elements: []
path: src/views/wiki-parts/ui/WikiParts.tsx
created_by: "agent:ontology-atlas-scripts"
dependencies: [capabilities/ontology-map]
relation_notes: { capabilities/ontology-map: Which part a file belongs to comes from the concepts and paths of the open map; without one a part is a code folder. }
---

Shows, for each part of the code, the reasons its commits gave, for as long as the lines they wrote stand. Nobody writes these pages.

Git names the commit behind every line at HEAD; one where a shallow clone cuts the history is the reason of none (`src-tauri/crates/standing-reasons/src/standing.rs:L88-L104`). A commit whose body says fewer than eight words gives no reason (`src-tauri/crates/standing-reasons/src/said.rs:L38-L42`).

## Includes
- The newest reasons by day, each part once.
- The parts as folders that fold: under their domains, or by folder without a map.
- A part with at most five reasons and three repairs, those with the most lines first: their titles, and beside them each reason whole with how many of its lines stand.
- A search of every commit's words, and what tickets decided, found and left there.

## Excludes
- Written pages and the sources they cite: `capabilities/library-workspace`.
- Changing or committing code: `capabilities/repository-source-control`.

## Uncertainty
- Read and used on macOS alone, and in no repository with a very long history.