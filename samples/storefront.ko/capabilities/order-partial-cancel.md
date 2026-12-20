---
uid: 92d12829-9b6c-4bce-8e03-978ca6462560
slug: capabilities/order-partial-cancel
kind: capability
title: Partial Cancellation
display_ko: 부분 취소
display_en: Partial Cancellation
description: "상품 일부를 빼고 나머지는 살려 두어서, 차액만 환불하고 남은 택배는 그대로 보냅니다. 전체 취소는 쉽지만, 부분 취소는 배송비, 쿠폰 최소 금액, 쌓인 적립금, 이미 꺼낸 재고를 한 번의 재계산으로 끌어들입니다."
domain: domains/order
dependencies: [capabilities/refund, capabilities/stock-tracking]
elements: []
relation_notes: { capabilities/refund: "차액만 돌려주며, 그 돈을 손님에게 보내는 일은 환불 처리가 합니다.", capabilities/stock-tracking: "상품을 빼면 이미 집어 둔 재고까지 재계산에 들어옵니다. 취소된 수량이 되돌아가는 곳은 재고 수량 관리입니다." }
---

# 부분 취소

상품 일부를 빼고 나머지는 살려 두어서, 차액만 환불하고 남은 택배는 그대로 보냅니다. 전체 취소는 쉽지만, 부분 취소는 배송비, 쿠폰 최소 금액, 쌓인 적립금, 이미 꺼낸 재고를 한 번의 재계산으로 끌어들입니다.

## Includes

- 어떤 상품을 빼고 차액을 얼마나 돌려줄지 정하는 일.
- 남은 상품에 맞춰 배송비, 할인, 적립금을 다시 계산하는 일.

## Excludes

- 주문을 통째로 끝내는 일. 더 간단한 경우라서 주문 취소가 맡습니다.
- 차액을 손님에게 보내는 일. 환불 처리가 합니다.

## Open questions

- [ ] 상품 하나를 취소하면 쿠폰 최소 금액 조건을 다시 확인하는지 살펴보기.
