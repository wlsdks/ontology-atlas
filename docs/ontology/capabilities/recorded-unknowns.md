---
uid: 51f7d21e-f742-4443-b48d-271aaeac81f3
slug: capabilities/recorded-unknowns
kind: capability
title: Recorded unknowns
display_en: Unverified
display_ko: 미검증
domain: domains/human-workbench
elements: []
path: src/views/unknowns/ui/UnknownsPage.tsx
created_by: "agent:ontology-atlas-scripts"
relates: [capabilities/gray-area-discovery]
relation_notes: { capabilities/gray-area-discovery: "Both are about the Uncertainty sections of concept documents: the Unverified tab shows them across the whole folder as rows to settle, and Gray Area is to give the ones around one selected concept as a reason to investigate, once the agent program fills nextReads; neither calls the other." }
---

Gathers what the folder's concept documents record under Uncertainty into the Unverified tab of the Review screen, lets the person's coding agent settle lines by reading code, and records a person's answer to a question. The old `/unknowns` address redirects to that tab.

An item's state follows its form: a done task records nothing, a line ending in a question mark asks a person, an open task needs a run, any other line is not checked yet (`unknown_of`, `src-tauri/crates/vault-document/src/uncertainty_items.rs:L127-L147`).

## Includes
- Four figures that select the list: not checked yet, questions, to decide, needs a run.
- A settle turn over at most 12 lines, and the after-turn difference computed from two reads.
- A failed read of the folder shown as the shared failed-read stage, one sentence and one retry, never the native error text (`src/shared/ui/status/read-failed-stage.tsx`).

## Excludes
- Choosing between a document and the code: a disagreement becomes a question.
- Changing coverage lines or a document reserved for a person.

## Uncertainty
- Not run in the installed app with a real agent; the settle request was replayed once on seven lines.
- Re-read 2026-12-19 after the fold into Review (#4692): the settle and record roles above are unchanged; the tab's own wiring in the Review page was not re-read line by line.
