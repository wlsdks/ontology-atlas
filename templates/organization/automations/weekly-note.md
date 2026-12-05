---
title: The weekly note
blocks:
  - id: thursday
    kind: start
    when: at-set-times
    every: week
    on: thursday
    at: "14:00"
  - id: week
    kind: read
    what: new-sources
  - id: record
    kind: read
    what: record-around
  - id: draft
    kind: ai-step
    title: Draft the weekly note
    result: text
  - id: late
    kind: branch
    test: past-due
    subject: ${record}
  - id: flag
    kind: make
    what: today-line
    content: ${record}
  - id: note
    kind: make
    what: deliverable-draft
    title: Weekly note
    content: ${draft}
lines:
  - thursday -> week
  - thursday -> record
  - week -> draft
  - record -> draft
  - draft -> late
  - draft -> note
  - late.yes -> flag
---

## draft

Write the note for this week's review: what arrived, what was decided, which promises
moved and which measures changed. Keep each point to one line and cite the document it
comes from.
