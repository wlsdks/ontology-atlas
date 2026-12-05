---
title: A follow-up on a promise
blocks:
  - id: due
    kind: start
    when: promise-nears-due
    days: 2
  - id: record
    kind: read
    what: record-around
  - id: reminder
    kind: ai-step
    title: Write a short reminder
    result: text
  - id: ask
    kind: ask-me
    question: Send this reminder to the project channel?
  - id: post
    kind: connect
    action: send
    service: team chat
    to: "#project"
    text: ${reminder}
lines:
  - due -> record
  - record -> reminder
  - reminder -> ask
  - ask -> post
---

## reminder

A promise is due in two days. Write a short, friendly reminder to the person who made it:
what they promised, to whom, by when, and the meeting where it was said.
