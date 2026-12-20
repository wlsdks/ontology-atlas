---
uid: dd2ecb07-d8ce-4d90-a3b9-a074c295b0cf
slug: capabilities/flash-sale
kind: capability
title: Flash Sale
display_ko: 타임세일
display_en: Flash Sale
description: "기다리면 정말 손해를 볼 만큼 짧은 시간 동안 값을 내리고, 시간이나 재고가 끝나는 순간 멈춥니다. 기본 가격은 판매가 관리에서, 남은 수량은 재고 수량 관리에서 가져옵니다. 세일 전에 담아 둔 장바구니에 어떤 가격을 보여 줄지는 아직 정하지 않았습니다."
domain: domains/marketing
dependencies: [capabilities/product-pricing, capabilities/stock-tracking]
relates: [capabilities/customer-messaging]
elements: [elements/sale-schedule]
relation_notes: { capabilities/product-pricing: "타임세일은 판매가 관리의 기본 가격 위에 할인가를 얹고, 시간이 끝나면 그 가격으로 되돌립니다.", capabilities/stock-tracking: "타임세일은 준비한 수량이 다 팔리면 일찍 끝납니다. 남은 수량은 재고 수량 관리에서 받아 옵니다.", capabilities/customer-messaging: "둘 다 마케팅의 일입니다. 타임세일은 지금 살 이유를 만들고, 고객 메시지 발송은 그런 이유를 사람에게 전합니다." }
---

# 타임세일

기다리면 정말 손해를 볼 만큼 짧은 시간 동안 값을 내리고, 시간이나 재고가 끝나는 순간 멈춥니다. 기본 가격은 판매가 관리에서, 남은 수량은 재고 수량 관리에서 가져옵니다. 세일 전에 담아 둔 장바구니에 어떤 가격을 보여 줄지는 아직 정하지 않았습니다.

## Includes

- 정해 둔 시각에 할인 가격을 켜고 끄는 일.
- 세일에 쓰기로 한 수량이 다 팔리면 일찍 끝내는 일.

## Excludes

- 세일이 끝나고 돌아갈 가격. 판매가 관리가 정합니다.
- 몇 주 동안 열어 두는 주제 페이지. 기획전에서 만듭니다.

## Uncertainty

시작하자마자 손님이 몰릴 때 쇼핑몰의 다른 곳이 얼마나 느려지는지 재 본 적이 없습니다.
