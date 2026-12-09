---
title: 범위 밖 요청 거절하기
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
    title: 합의한 범위 밖 요청 찾기
    result: list
  - id: none
    kind: branch
    test: list-empty
    subject: ${outside}
  - id: ask
    kind: ask-me
    question: 이 요청들을 거절하는 답장 초안을 만들까요?
  - id: reply
    kind: make
    what: deliverable-draft
    title: 범위 답장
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

새로 들어온 자료에서 기록이 합의한 범위를 벗어난 요청을 하나씩 적어 주세요.
요청마다 범위를 정한 결정의 이름과 그 문장을 그대로 옮겨서, 답장이 이유와 함께
거절할 수 있게 해 주세요.
