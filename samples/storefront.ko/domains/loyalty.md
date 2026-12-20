---
uid: b57e68c5-76fb-4c7f-9977-4eb2259d3729
slug: domains/loyalty
kind: domain
title: Loyalty
display_ko: 적립·멤버십
display_en: Loyalty
description: "손님이 다시 오는 이유입니다. 쌓아 둔 적립금, 잃고 싶지 않은 등급, 모으고 있는 보상."
capabilities: [capabilities/expiry-policy, capabilities/points-accrual, capabilities/points-redemption, capabilities/reward-catalog, capabilities/tier-evaluation]
elements: [elements/point-balance]
relates: [domains/customer, domains/order]
relation_notes: { domains/customer: "둘 다 같은 회원을 다룹니다. 적립·멤버십 영역은 등급 계산을 설계하고, 등급이 주는 혜택은 회원 영역이 보여 줍니다.", domains/order: "적립금과 등급은 주문에서 자랍니다. 주문 영역은 주문의 상태가 바뀔 때 적립금을 만듭니다." }
---

# 적립·멤버십

손님이 다시 오는 이유입니다. 쌓아 둔 적립금, 잃고 싶지 않은 등급, 모으고 있는 보상.

지금 만들어진 것은 잔액뿐입니다. 적립, 사용, 소멸, 교환 상품, 등급 산정은 계획으로 적어 두었습니다. 따르는 규칙은 하나입니다. 적립금은 손님과 한 약속이므로, 첫 적립금을 주기 전에 조건부터 정합니다.

## Includes

- 적립금을 어떻게 쌓고, 쓰고, 없앨지에 대한 계획과 손님에게 보이는 잔액.
- 모아서 받을 보상과, 등급을 정하는 계산.

## Excludes

- 지금 구매할 때 주는 적립금. 마케팅 영역의 적립금 기능이 맡고 있습니다.
- 등급에 따라 쇼핑몰에서 받는 혜택. 회원 영역이 보여 줍니다.

## Uncertainty

지금의 적립금을 마케팅에서 이쪽으로 옮길지, 둘로 나눠 둘지 정하지 않았습니다.
