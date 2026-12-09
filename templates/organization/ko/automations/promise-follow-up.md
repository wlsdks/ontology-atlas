---
title: 약속 기한 챙기기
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
    title: 짧은 알림 쓰기
    result: text
  - id: ask
    kind: ask-me
    question: 이 알림을 프로젝트 채널에 보낼까요?
  - id: post
    kind: connect
    action: send
    service: 팀 채팅
    to: "#project"
    text: ${reminder}
lines:
  - due -> record
  - record -> reminder
  - reminder -> ask
  - ask -> post
---

## reminder

약속 기한이 이틀 남았어요. 약속한 사람에게 보낼 짧고 정중한 알림을 써 주세요.
무엇을 누구에게 언제까지 약속했는지, 어느 회의에서 나온 말인지 담아 주세요.
