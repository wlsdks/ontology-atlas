---
uid: bdecb4b7-0463-4378-ab15-7ee12da0593e
slug: domains/inventory
kind: domain
title: Inventory
display_ko: 재고
display_en: Inventory
description: "이 영역은 \"실제로 몇 개 있고, 그중 몇 개는 이미 팔린 것으로 쳐야 하나?\"라는 질문을 맡습니다. 선반 위의 수와 팔 수 있는 수는 다른 숫자입니다. 1분 전에 주문된 물건은 아직 선반에 있어도 팔린 것으로 쳐야 하고, 둘을 섞으면 없는 물건을 팔게 됩니다."
capabilities: [capabilities/restock-alert, capabilities/stock-receiving, capabilities/stock-reservation, capabilities/stock-tracking]
elements: [elements/backorder-queue, elements/purchase-order, elements/restock-subscription, elements/shelf-location, elements/stock-adjustment, elements/stock-count-sheet, elements/stock-hold, elements/stock-ledger, elements/stock-snapshot, elements/supplier-lead-time]
relates: [domains/fulfillment]
relation_notes: { domains/fulfillment: "둘 다 같은 상자를 다룹니다. 재고 영역은 수량을 지키고, 배송 영역은 선반에서 물건을 꺼내 옮깁니다." }
---

# 재고

이 영역은 "실제로 몇 개 있고, 그중 몇 개는 이미 팔린 것으로 쳐야 하나?"라는 질문을 맡습니다. 선반 위의 수와 팔 수 있는 수는 다른 숫자입니다. 1분 전에 주문된 물건은 아직 선반에 있어도 팔린 것으로 쳐야 하고, 둘을 섞으면 없는 물건을 팔게 됩니다.

흐름은 네 단계입니다. 공급사에서 물건이 들어오면 입고가 수를 올리고, 재고 추적이 그 숫자를 계속 지켜보고, 주문이 들어오는 순간 예약이 그 수량을 떼어 두고, 품절되면 재입고 알림이 기다리던 손님에게 알립니다.

지도에서 이 영역은 반대 모양입니다. 하는 일은 넷, 지키는 것은 열. 재고는 "숫자 하나"처럼 보이지만 실제로는 원장, 실사 수량, 조정, 스냅숏을 따로 갖고 있고, 이 넷이 어긋나는 순간이 재고 사고입니다. 여기서 늘어나는 것은 기능이 아니라 서로 구분해야 하는 것들입니다.

가장 흔한 사고는 초과 판매입니다. 두 손님이 마지막 하나를 거의 같은 순간에 사는 경우입니다. 예약이 추적보다 늦으면 반드시 일어나므로, 네 단계 중 예약부터 정확해야 합니다. 경계는 이렇습니다. 품절 상품을 화면에 어떻게 보일지는 상품 영역, 선반에서 실제로 꺼내는 일은 배송 영역이 맡고, 이 영역은 숫자가 참인지만 지킵니다.

## Includes

- 무엇이 들어왔고, 주문 몫으로 얼마를 떼어 두었고, 몇 개를 더 팔 수 있는지 아는 일.
- 선반을 세어 바로잡은 것까지, 숫자가 바뀔 때마다 이유를 남기는 일.
- 기다리던 손님에게 물건이 다시 들어왔다고 알리는 일.

## Excludes

- 상품을 색과 사이즈로 나누는 일. 첫 수량을 세기 전에 상품 영역이 합니다.
- 선반까지 걸어가 상자를 싸는 일. 배송 영역의 일입니다.

## Open questions

- 결제가 끝나지 않으면 예약한 재고를 얼마 동안 잡아 두는지.
