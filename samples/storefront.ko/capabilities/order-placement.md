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
---

# 주문 확정

쇼핑몰이 손님에게 지켜야 할 약속이 생기는 순간입니다. 주문번호가 만들어지고 그 약속이 효력을 갖습니다. 결제가 승인되고 재고를 잡아 둔 때에만 일어나며, 그 순간의 가격, 할인, 주소를 복사해 주문에 고정합니다.
