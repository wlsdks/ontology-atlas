---
title: 인수인계
blocks:
  - id: by-hand
    kind: start
    when: by-hand
  - id: record
    kind: read
    what: record-around
  - id: open
    kind: ai-step
    title: 아직 열려 있는 일 적기
    result: list
  - id: each
    kind: for-each
    over: ${open}
    cap: 50
  - id: brief
    kind: ai-step
    title: 지금 상태와 물어볼 사람 적기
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
    title: 인수인계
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

기록에서 아직 지켜지지 않은 약속과 답이 없는 질문을 모두 적어 주세요.
하나마다 맡은 사람을 함께 적어 주세요.

## brief

이 항목에 대해 두 줄로 써 주세요. 지금 어디까지 왔는지, 그리고 누구에게 물어보면 되는지요.
