---
uid: 0a89c65f-a592-4203-8670-c04c8ddee961
slug: capabilities/coupon-redeem
kind: capability
title: Coupon Redemption
display_ko: 쿠폰 사용
display_en: Coupon Redemption
description: "쿠폰을 쓰려는 장바구니와 맞춰 보고 딱 한 번만 쓰이게 합니다. 규칙은 대부분 여기서 실제로 걸립니다. 쿠폰은 고를 때가 아니라 주문이 확정될 때 사라집니다. 그래서 결제가 실패하면 쿠폰을 돌려줘야 합니다."
domain: domains/marketing
dependencies: [capabilities/coupon-issue]
elements: [elements/coupon-wallet]
relation_notes: { capabilities/coupon-issue: "쿠폰 사용은 발급할 때 정한 금액과 조건에 장바구니를 맞춰 봅니다. 발급되지 않은 쿠폰에는 맞춰 볼 조건이 없습니다." }
---

# 쿠폰 사용

쿠폰을 쓰려는 장바구니와 맞춰 보고 딱 한 번만 쓰이게 합니다. 규칙은 대부분 여기서 실제로 걸립니다. 쿠폰은 고를 때가 아니라 주문이 확정될 때 사라집니다. 그래서 결제가 실패하면 쿠폰을 돌려줘야 합니다.

## Includes

- 최소 금액, 쓸 수 있는 상품, 만료일을 확인하는 일.
- 주문이 확정되면 쓴 것으로 표시하고, 결제가 실패하면 다시 쓸 수 있게 하는 일.

## Excludes

- 조건을 만드는 일. 쿠폰 발급에서 먼저 정해 둡니다.
- 상품 하나를 뺀 뒤 할인을 다시 나누는 일. 부분 취소가 계산합니다.

## Uncertainty

기기 두 대에서 같은 쿠폰을 같은 순간에 쓰면 어떻게 되는지 시험해 보지 않았습니다.
