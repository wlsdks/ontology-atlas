---
uid: 12fdd120-8b2e-4f79-933a-7a20fef0ed2c
slug: capabilities/order-cancel
kind: capability
title: Order Cancellation
display_ko: 주문 취소
display_en: Order Cancellation
description: "배송하기 전에 주문 전체를 없던 일로 합니다. 돈은 결제 취소로 전부 돌아가고, 잡아 둔 재고는 원장으로 돌아가고, 주문은 더 이상 지켜야 할 약속이 아닙니다. 주문의 일부만 취소하는 것은 더 어려운 다른 기능이고, 물건이 나간 뒤라면 취소가 아니라 반품이 됩니다."
domain: domains/order
dependencies: [capabilities/payment-cancel, capabilities/stock-tracking]
relates: [capabilities/order-partial-cancel]
elements: []
relation_notes: { capabilities/payment-cancel: "배송 전 취소는 금액이 승인만 되고 아직 정산되지 않은 때라서, 돈은 결제 취소로 전부 돌아갑니다.", capabilities/stock-tracking: "잡아 둔 재고는 재고 수량 관리가 지키는 원장으로 돌아갑니다. 판매와 선점이 뺀 수량을 취소가 되돌리는 곳입니다.", capabilities/order-partial-cancel: "둘 다 배송 전에 주문을 멈춥니다. 주문 취소는 전부를 끝내고, 부분 취소는 일부 상품만 빼고 남은 상품의 배송비, 쿠폰, 적립금을 다시 계산합니다." }
---

# 주문 취소

배송하기 전에 주문 전체를 없던 일로 합니다. 돈은 결제 취소로 전부 돌아가고, 잡아 둔 재고는 원장으로 돌아가고, 주문은 더 이상 지켜야 할 약속이 아닙니다. 주문의 일부만 취소하는 것은 더 어려운 다른 기능이고, 물건이 나간 뒤라면 취소가 아니라 반품이 됩니다.

## Includes

- 아직 보내지 않은 주문을 통째로 끝내고, 돈과 재고를 함께 풀어 주는 일.
- 그 주문에 쓴 쿠폰을 다시 쓸 수 있게 하는 일.

## Excludes

- 여러 상품 중 하나만 빼는 일. 부분 취소가 맡습니다.
- 이미 창고를 떠난 물건. 반품 접수로 처리합니다.

## Uncertainty

지금 막 꺼내고 있는 주문은 창고에 전화해서 멈춥니다. 매번 제때 멈출 수 있는지는 확실하지 않습니다.
