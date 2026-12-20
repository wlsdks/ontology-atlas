---
uid: 136f0b27-488a-41c4-8bac-49705a81ce19
slug: elements/coupon-wallet
kind: element
title: Coupon Wallet
display_ko: 보유 쿠폰함
display_en: Coupon Wallet
description: "한 사람이 지금 가진 쿠폰들이고, 쿠폰마다 이미 썼는지 아직 쓸 수 있는지 표시되어 있습니다. 쿠폰 정책은 쿠폰이 무엇인지를, 보유 쿠폰함은 누가 몇 장을 어떤 상태로 갖고 있는지를 말합니다."
domain: domains/marketing
dependencies: [elements/coupon-policy]
relation_notes: { elements/coupon-policy: "쿠폰함은 누가 어떤 상태의 쿠폰을 몇 장 가졌는지 말합니다. 쿠폰 하나가 얼마이고 언제 쓸 수 있는지는 쿠폰 정책에서 옵니다." }
---

# 보유 쿠폰함

한 사람이 지금 가진 쿠폰들이고, 쿠폰마다 이미 썼는지 아직 쓸 수 있는지 표시되어 있습니다. 쿠폰 정책은 쿠폰이 무엇인지를, 보유 쿠폰함은 누가 몇 장을 어떤 상태로 갖고 있는지를 말합니다.

## Includes

- 그 사람이 가진 쿠폰들, 쿠폰마다의 상태, 쓴 주문.

## Excludes

- 적립금. 적립금 원장에 따로 적습니다.

## Uncertainty

곧 끝나는 쿠폰을 며칠 전에 알려야 좋은지 시험해 보지 않았습니다.
