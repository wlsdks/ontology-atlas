---
uid: defe81dc-dfc4-426d-bd64-3cf587392583
slug: capabilities/order-placement
kind: capability
title: Order Placement
display_ko: 주문 확정
display_en: Order Placement
description: "쇼핑몰이 손님에게 지켜야 할 약속이 생기는 순간입니다. 주문번호가 만들어지고 그 약속이 효력을 갖습니다. 결제가 승인되고 재고를 잡아 둔 때에만 일어나며, 그 순간의 가격, 할인, 주소를 복사해 주문에 고정합니다."
domain: domains/order
dependencies: [capabilities/checkout, capabilities/payment-authorize, capabilities/stock-reservation]
elements: [elements/order-line-item, elements/order-number, elements/order-record]
relation_notes: { capabilities/checkout: "주문 확정은 그 순간의 가격, 할인, 주소를 얼려 둡니다. 그것들을 초안 하나로 모은 곳이 주문서 작성입니다.", capabilities/payment-authorize: "주문은 결제가 승인되어야 확정됩니다. 돈을 보장받는 일은 결제 승인이 맡습니다.", capabilities/stock-reservation: "주문은 재고가 잡혀 있어야 확정됩니다. 그래야 마지막 하나를 두 사람에게 약속하지 않습니다." }
---

# 주문 확정

쇼핑몰이 손님에게 지켜야 할 약속이 생기는 순간입니다. 주문번호가 만들어지고 그 약속이 효력을 갖습니다. 결제가 승인되고 재고를 잡아 둔 때에만 일어나며, 그 순간의 가격, 할인, 주소를 복사해 주문에 고정합니다.

## Includes

- 주문번호를 만들고, 주문 기록과 그 안의 상품 항목을 쓰는 일.
- 결제와 재고 양쪽에서 된다는 답을 모두 받고 나서야 주문을 성립시키는 일.

## Excludes

- 금액을 보장받는 일. 결제 승인이 맡습니다.
- 나중에 주소나 상품을 바꾸는 일. 각각 따로 기능이 있습니다.

## Uncertainty

결제 대행사(PG)가 승인했는데 답이 오다가 사라지면, 그것을 어떻게 제때 알아낼지 다 풀지 못했습니다.
