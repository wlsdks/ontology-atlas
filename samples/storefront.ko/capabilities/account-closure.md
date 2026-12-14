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
---

# 회원 탈퇴

손님이 탈퇴 버튼을 누르면 계정이 잠기고 개인 정보가 지워지지만, 주문과 결제 기록은 법이 정한 기간 동안 남습니다. 탈퇴는 무엇을 지우고 무엇을 남길지 정하는 일이고, 지우는 일은 진행 중인 주문과 환불이 끝나기를 먼저 기다립니다.
