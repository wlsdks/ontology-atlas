---
title: A note for the product team
blocks:
  - id: friday
    kind: start
    when: at-set-times
    every: week
    on: friday
    at: "16:00"
  - id: week
    kind: read
    what: new-sources
  - id: asks
    kind: ai-step
    title: Collect what customers asked for
    result: list
  - id: empty
    kind: branch
    test: list-empty
    subject: ${asks}
  - id: note
    kind: make
    what: deliverable-draft
    title: Note for the product team
    content: ${asks}
  - id: ask
    kind: ask-me
    question: Send this note to the product team?
  - id: post
    kind: connect
    action: send-to-address
    address: "https://hooks.example.com/product-team"
    text: ${note}
lines:
  - friday -> week
  - week -> asks
  - asks -> empty
  - empty.no -> note
  - note -> ask
  - ask -> post
---

## asks

From this week's sources, list what customers asked the product to do or change. Name the
customer, quote the request and say how often it came up.
