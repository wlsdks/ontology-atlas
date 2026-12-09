---
title: 회의가 끝나면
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
    title: 결정·약속·질문 뽑기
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
    question: 기록과 다른 점을 요약한 초안을 만들까요?
  - id: summary
    kind: make
    what: deliverable-draft
    title: 회의 요약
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

방금 들어온 회의록에서 무엇이 결정됐는지, 누가 무엇을 언제까지 약속했는지,
아직 답이 없는 질문이 무엇인지 적어 주세요. 하나마다 근거가 된 문장을 그대로 옮기고
누가 말했는지 밝혀 주세요.
