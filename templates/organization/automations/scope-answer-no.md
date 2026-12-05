---
title: A scope answer that says no
blocks:
  - id: arrives
    kind: start
    when: source-arrives
  - id: request
    kind: read
    what: new-sources
  - id: record
    kind: read
    what: record-around
  - id: outside
    kind: ai-step
    title: Find requests outside the agreed scope
    result: list
  - id: none
    kind: branch
    test: list-empty
    subject: ${outside}
  - id: ask
    kind: ask-me
    question: Draft a reply that declines these requests?
  - id: reply
    kind: make
    what: deliverable-draft
    title: Scope reply
    content: ${outside}
lines:
  - arrives -> request
  - arrives -> record
  - request -> outside
  - record -> outside
  - outside -> none
  - none.no -> ask
  - ask -> reply
---

## outside

List each request in the new source that falls outside the scope the record agreed. For
each, name the decision that sets the scope and quote its line, so the reply can say no
with the reason.
