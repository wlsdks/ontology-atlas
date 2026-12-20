---
uid: c4b5557d-fb71-4a66-8b01-7d6c66614d02
slug: capabilities/membership-tier
kind: capability
title: Membership Tier
display_ko: 회원 등급
display_en: Membership Tier
description: "일정 기간 동안 실제로 쓴 금액으로 회원의 등급을 매기고, 등급에 따라 보이는 가격과 혜택이 실제로 달라집니다. 쓴 금액은 취소와 환불을 빼고 세어야 합니다. 그러지 않으면 샀다가 반품하는 방법으로 등급을 올릴 수 있습니다."
domain: domains/customer
dependencies: [capabilities/order-placement]
relates: [capabilities/loyalty-point]
elements: [elements/tier-rule]
relation_notes: { capabilities/order-placement: "등급은 손님이 실제로 쓴 금액, 즉 확정된 주문에서 취소와 환불을 뺀 금액으로 셉니다.", capabilities/loyalty-point: "둘 다 손님의 구매를 다른 방식으로 보상합니다. 회원 등급은 가격과 혜택이 붙은 등급으로, 적립금은 구매마다 쌓이는 금액으로 돌려줍니다." }
---

# 회원 등급

일정 기간 동안 실제로 쓴 금액으로 회원의 등급을 매기고, 등급에 따라 보이는 가격과 혜택이 실제로 달라집니다. 쓴 금액은 취소와 환불을 빼고 세어야 합니다. 그러지 않으면 샀다가 반품하는 방법으로 등급을 올릴 수 있습니다.

## Includes

- 회원에게 지금 등급과 혜택, 다음 등급까지 얼마나 남았는지 보여 주는 일.
- 쇼핑하는 동안 등급에 맞는 가격과 혜택을 적용하는 일.

## Excludes

- 구매할 때마다 쌓이는 돈. 적립금이 맡습니다.
- 구매 내역으로 등급을 계산하는 새 방식. 등급 산정에 계획으로 따로 적어 두었습니다.

## Uncertainty

등급이 곧 내려갈 회원에게 미리 알릴지는 아직 고르지 않았습니다.
