---
uid: 1481e831-03ab-46ac-8f77-d7cc4e42ef47
slug: capabilities/return-request
kind: capability
title: Return Request
display_ko: 반품 접수
display_en: Return Request
description: "물건을 받은 손님이 돌려보내고 싶다고 한 것을 기록하고, 뒤따르는 회수와 환불을 시작합니다. 반품 배송비를 누가 낼지는 손님이 밝힌 이유에 달려 있습니다. 그래서 이유는 손님이 고르지만, 물건이 도착한 뒤에 확인합니다."
domain: domains/support
dependencies: [capabilities/order-lookup, capabilities/return-pickup]
relates: [capabilities/exchange-request, capabilities/refund-review]
elements: [elements/return-record]
relation_notes: { capabilities/order-lookup: "반품은 이미 도착한 상품에 대해, 반품 기간 안에서만 접수합니다. 그래서 주문 조회가 보여 주는 배송 완료 상태와 그 시각이 필요합니다.", capabilities/return-pickup: "반품 접수는 회수를 예약하고, 반품 회수가 손님 집으로 기사를 보냅니다.", capabilities/exchange-request: "둘 다 이미 도착한 상품에서 시작하고 둘 다 회수가 필요합니다. 반품은 환불로, 교환은 다른 상품으로 끝납니다.", capabilities/refund-review: "접수할 때 손님이 고른 사유는 상품이 도착한 뒤 환불 심사가 확인합니다." }
---

# 반품 접수

물건을 받은 손님이 돌려보내고 싶다고 한 것을 기록하고, 뒤따르는 회수와 환불을 시작합니다. 반품 배송비를 누가 낼지는 손님이 밝힌 이유에 달려 있습니다. 그래서 이유는 손님이 고르지만, 물건이 도착한 뒤에 확인합니다.

## Includes

- 반품할 수 있는 기간 안에 상품과 이유를 받아 적는 일.
- 회수를 예약하고, 물건이 돌아오면 다음 단계로 넘기는 일.

## Excludes

- 다른 사이즈나 색으로 바꾸는 일. 교환 접수가 맡습니다.
- 아직 보내지 않은 주문. 택배가 오갈 것 없이 주문 취소로 끝냅니다.

## Uncertainty

손님이 고른 이유가 확인해 보니 사실과 달랐던 경우가 얼마나 되는지 모아 보지 않았습니다.
