---
title: After a meeting
blocks:
  - id: arrives
    kind: start
    when: source-arrives
  - id: minutes
    kind: read
    what: new-sources
  - id: record
    kind: read
    what: record-around
  - id: extract
    kind: ai-step
    title: Pull out decisions, promises and questions
    result: list
  - id: differs
    kind: branch
    test: differs-from-record
    subject: ${extract}
  - id: today
    kind: make
    what: today-line
    content: ${extract}
  - id: ask
    kind: ask-me
    question: Draft a summary of what differs from the record?
  - id: summary
    kind: make
    what: deliverable-draft
    title: Meeting summary
    content: ${extract}
lines:
  - arrives -> minutes
  - arrives -> record
  - minutes -> extract
  - record -> extract
  - extract -> differs
  - differs.yes -> ask
  - differs.no -> today
  - ask -> summary
---

## extract

From the minutes that just arrived, list what was decided, who promised what by when,
and the questions still open. Quote the sentence each one rests on and name who said it.
