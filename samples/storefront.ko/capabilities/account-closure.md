---
uid: 0caae896-a624-4a9b-b2e0-8317236ff7f9
slug: capabilities/account-closure
kind: capability
title: Account Closure
display_ko: 회원 탈퇴
display_en: Account Closure
description: "손님이 탈퇴 버튼을 누르면 계정이 잠기고 개인 정보가 지워지지만, 주문과 결제 기록은 법이 정한 기간 동안 남습니다. 탈퇴는 무엇을 지우고 무엇을 남길지 정하는 일이고, 지우는 일은 진행 중인 주문과 환불이 끝나기를 먼저 기다립니다."
domain: domains/customer
dependencies: [capabilities/order-lookup]
elements: []
review_state: human_decides
review_note: "탈퇴 뒤 결제 기록을 얼마나 남길지는 법적 보존 기간의 문제라서 소스로는 답할 수 없습니다."
relation_notes: { capabilities/order-lookup: "진행 중인 주문과 환불이 끝나야 지울 수 있으므로, 탈퇴는 각 주문의 상태를 알아야 합니다. 접수부터 배송 완료까지의 상태는 주문 조회가 보여 줍니다." }
---

# 회원 탈퇴

손님이 탈퇴 버튼을 누르면 계정이 잠기고 개인 정보가 지워지지만, 주문과 결제 기록은 법이 정한 기간 동안 남습니다. 탈퇴는 무엇을 지우고 무엇을 남길지 정하는 일이고, 지우는 일은 진행 중인 주문과 환불이 끝나기를 먼저 기다립니다.

## Includes

- 계정을 잠그고, 로그인 세션을 끝내고, 이름과 연락처, 주소, 찜 목록을 지우는 일.
- 남겨야 하는 주문을 그 주문을 한 사람과 떼어 놓는 일.

## Excludes

- 아직 진행 중인 주문을 멈추는 일. 주문 취소나 반품이 먼저 끝내야 합니다.
- 광고만 그만 받는 일. 탈퇴하지 않고 회원 계정의 동의만 바꾸면 됩니다.

## Uncertainty

쓰지 않은 적립금을 바로 없앨지, 먼저 알리고 없앨지 합의하지 못했습니다.
