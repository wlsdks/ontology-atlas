---
title: 제품팀에 전할 내용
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
    title: 고객 요청 모으기
    result: list
  - id: empty
    kind: branch
    test: list-empty
    subject: ${asks}
  - id: note
    kind: make
    what: deliverable-draft
    title: 제품팀에 전할 내용
    content: ${asks}
  - id: ask
    kind: ask-me
    question: 이 내용을 제품팀에 보낼까요?
  - id: post
    kind: connect
    action: send-to-address
    connection: 제품팀 채팅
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

이번 주 자료에서 고객이 제품에 해 달라거나 바꿔 달라고 한 것을 적어 주세요.
고객 이름을 밝히고, 요청한 말을 그대로 옮기고, 몇 번 나왔는지 적어 주세요.
