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
---

# 부분 취소

상품 일부를 빼고 나머지는 살려 두어서, 차액만 환불하고 남은 택배는 그대로 보냅니다. 전체 취소는 쉽지만, 부분 취소는 배송비, 쿠폰 최소 금액, 쌓인 적립금, 이미 꺼낸 재고를 한 번의 재계산으로 끌어들입니다.

## Open questions

- [ ] 상품 하나를 취소하면 쿠폰 최소 금액 조건을 다시 확인하는지 살펴보기.
