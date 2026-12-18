---
uid: d6c66098-542f-4781-9199-04d3f0b6119b
slug: capabilities/checkout
kind: capability
title: Checkout
display_ko: 주문서 작성
display_en: Checkout
description: "장바구니를 구체적인 제안으로 바꿉니다. 이 상품들을, 이 주소로, 이 쿠폰을 써서, 이렇게 결제한다는 제안입니다. 손님이 가장 많이 떠나는 곳도 여기입니다. 그래서 하나를 더 물을 때마다 대가가 따릅니다."
domain: domains/order
dependencies: [capabilities/address-book, capabilities/cart, capabilities/coupon-redeem]
elements: [elements/checkout-draft]
---

# 주문서 작성

장바구니를 구체적인 제안으로 바꿉니다. 이 상품들을, 이 주소로, 이 쿠폰을 써서, 이렇게 결제한다는 제안입니다. 손님이 가장 많이 떠나는 곳도 여기입니다. 그래서 하나를 더 물을 때마다 대가가 따릅니다.

## Includes

- 주소, 쿠폰, 결제 수단을 초안 하나에 모으는 일.
- 상품, 할인, 배송비를 더해 낼 금액을 계산하는 일.

## Excludes

- 쿠폰을 쓸 수 있는지 판단하는 일. 쿠폰 사용이 답합니다.
- 주문을 확정하는 일. 주문 확정 전에는 아무것도 약속하지 않습니다.

## Uncertainty

떠난 사람의 수만 셉니다. 어떤 질문 때문에 떠났는지는 모릅니다.
