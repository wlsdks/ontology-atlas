---
title: After a merge
blocks:
  - id: merged
    kind: start
    when: commit-lands
    branch: main
  - id: changed
    kind: read
    what: changed-concepts
  - id: recheck
    kind: ai-step
    title: Reread whether documents and code still match
    result: list
  - id: matches
    kind: branch
    test: list-empty
    subject: ${recheck}
  - id: stamp
    kind: make
    what: accurate-stamp
    content: ${changed}
  - id: each
    kind: for-each
    over: ${recheck}
    cap: 20
  - id: issue
    kind: connect
    action: send
    service: issue tracker
    to: example/repository
    text: ${each}
  - id: proposal
    kind: make
    what: review-proposal
    content: ${each}
lines:
  - merged -> changed
  - changed -> recheck
  - recheck -> matches
  - matches.yes -> stamp
  - matches.no -> each
  - each.body -> issue
  - each.body -> proposal
---

## recheck

Reread each concept whose code changed in this merge against its document. List the ones
where the document no longer says what the code does, with the document's line and the
code's line side by side.
