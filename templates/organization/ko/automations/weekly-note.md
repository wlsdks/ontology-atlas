---
title: 주간 보고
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
    title: 주간 보고 초안 쓰기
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
    title: 주간 보고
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

이번 주 점검에 쓸 보고를 써 주세요. 들어온 자료, 결정된 것, 움직인 약속,
바뀐 지표를 담아 주세요. 항목마다 한 줄로 쓰고 근거가 된 문서를 밝혀 주세요.
