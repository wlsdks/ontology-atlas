---
title: A handover
blocks:
  - id: by-hand
    kind: start
    when: by-hand
  - id: record
    kind: read
    what: record-around
  - id: open
    kind: ai-step
    title: List what is still open
    result: list
  - id: each
    kind: for-each
    over: ${open}
    cap: 50
  - id: brief
    kind: ai-step
    title: Say where it stands and whom to ask
    result: text
  - id: page
    kind: make
    what: markdown-file
    folder: deliverables/handover
    name: ${each}
    content: ${brief}
  - id: summary
    kind: make
    what: deliverable-draft
    title: Handover
    content: ${open}
lines:
  - by-hand -> record
  - record -> open
  - open -> each
  - each.body -> brief
  - brief -> page
  - each.after -> summary
---

## open

List every promise still open and every question still unanswered in the record, each
with the person who holds it.

## brief

For this item, write two lines: where it stands now, and whom to ask about it.
