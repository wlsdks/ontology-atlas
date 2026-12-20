---
uid: 7ca242f1-6b2e-466e-8d2b-b2e5749d3576
slug: capabilities/restock-alert
kind: capability
title: Restock Alert
display_ko: 재입고 알림
display_en: Restock Alert
description: "품절된 상품을 누가 원했는지 기억해 두었다가 재고가 들어오는 순간 알려서, 놓친 판매를 나중의 판매로 바꿉니다. 들어온 수량보다 많은 사람에게 알리면 손님을 한 번 더 실망시킵니다. 그래서 신청한 순서대로 나눠서 알립니다. 한 번에 몇 명씩 알릴지는 아직 정하지 않았습니다."
domain: domains/inventory
dependencies: [capabilities/customer-messaging, capabilities/stock-tracking]
elements: [elements/restock-subscription]
relation_notes: { capabilities/customer-messaging: "재입고 알림은 고객 메시지 발송이 문자나 푸시로 전합니다.", capabilities/stock-tracking: "알림은 재고가 돌아오는 순간 나갑니다. 수량보다 많은 사람에게 알리면 두 번째 실망을 만들기 때문에, 재고 수량 관리의 수량이 필요합니다." }
---

# 재입고 알림

품절된 상품을 누가 원했는지 기억해 두었다가 재고가 들어오는 순간 알려서, 놓친 판매를 나중의 판매로 바꿉니다. 들어온 수량보다 많은 사람에게 알리면 손님을 한 번 더 실망시킵니다. 그래서 신청한 순서대로 나눠서 알립니다. 한 번에 몇 명씩 알릴지는 아직 정하지 않았습니다.

## Includes

- 품절 상품 하나에 대한 신청을 받고, 다시 들어오면 한 번 알리는 일.
- 오래된 신청부터 차례로 처리하는 일.

## Excludes

- 알림을 받은 사람 몫을 남겨 두는 일. 먼저 결제하는 사람이 사고, 그 순서는 재고 선점이 가립니다.
- 문자나 푸시로 메시지를 전하는 일. 고객 메시지 발송에 맡깁니다.

## Uncertainty

다시 들어왔을 때도 여전히 사고 싶어 하는 사람이 얼마나 되는지 알아보지 않았습니다.
