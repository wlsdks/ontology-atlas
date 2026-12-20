---
uid: 1d55c6ee-c0ef-49a4-8cb7-5ac3a0636d43
slug: capabilities/points-redemption
kind: capability
title: Points Redemption
display_ko: 적립금 사용
display_en: Points Redemption
description: "손님이 결제할 때 적립금을 돈과 함께, 또는 돈 대신 쓰게 합니다. 결제 승인에 기대는 이유는 하나입니다. 적립금부터 뺐는데 카드 승인이 실패하면, 손님 눈에는 적립금이 이유 없이 사라진 것으로 보입니다. 최소 사용 금액, 쿠폰과 함께 쓸 수 있는지, 부분 취소 때 무엇부터 돌려줄지는 아직 정하지 않았습니다."
domain: domains/loyalty
dependencies: [capabilities/payment-authorize]
elements: []
relation_notes: { capabilities/payment-authorize: "카드 승인이 실패하기 전에 적립금을 빼 버리면 손님에게는 적립금이 그냥 사라진 것처럼 보입니다. 그래서 카드가 거절되면 적립금을 돌려줍니다." }
---

# 적립금 사용

손님이 결제할 때 적립금을 돈과 함께, 또는 돈 대신 쓰게 합니다. 결제 승인에 기대는 이유는 하나입니다. 적립금부터 뺐는데 카드 승인이 실패하면, 손님 눈에는 적립금이 이유 없이 사라진 것으로 보입니다. 최소 사용 금액, 쿠폰과 함께 쓸 수 있는지, 부분 취소 때 무엇부터 돌려줄지는 아직 정하지 않았습니다.

## Includes

- 적립금을 얼마나 쓸지 고르고, 남은 결제 금액을 그만큼 줄이는 일.
- 카드가 거절되면 적립금을 돌려주는 일.

## Excludes

- 적립금을 정해진 선물과 바꾸는 일. 교환 상품에서 합니다.
- 적립금을 언제까지 쓸 수 있는지. 소멸 정책에서 다룹니다.

## Uncertainty

전부 적립금으로 내는 주문에도 결제 승인이 필요한지 끝까지 따져 보지 않았습니다.
