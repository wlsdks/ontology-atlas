---
uid: 3493ba46-3e32-4b57-8fa5-94218aeb4217
slug: capabilities/points-accrual
kind: capability
title: Points Accrual
display_ko: 적립
display_en: Points Accrual
description: "주문 하나가 적립금을 얼마나 쌓아 주고, 그 적립금을 언제부터 쓸 수 있는지 정합니다. 아직은 계획입니다. 쌓아 주는 시점을 정하지 못했습니다. 바로 주면 반품할 때 적립금을 도로 가져와야 하고, 반품 기간이 지나기를 기다리면 3주 동안 \"제 적립금은 어디 있나요?\"라는 말을 듣습니다."
domain: domains/loyalty
dependencies: [capabilities/order-placement]
elements: []
relation_notes: { capabilities/order-placement: "적립금은 주문마다 쌓입니다. 쓸 수 있게 되는 시점은 그 주문이 나중에 반품될 위험과 저울질하며 아직 정하는 중입니다." }
---

# 적립

주문 하나가 적립금을 얼마나 쌓아 주고, 그 적립금을 언제부터 쓸 수 있는지 정합니다. 아직은 계획입니다. 쌓아 주는 시점을 정하지 못했습니다. 바로 주면 반품할 때 적립금을 도로 가져와야 하고, 반품 기간이 지나기를 기다리면 3주 동안 "제 적립금은 어디 있나요?"라는 말을 듣습니다.

## Includes

- 주문마다 얼마를 쌓아 줄지, 며칠 뒤부터 쓸 수 있는지.
- 무엇에 적립금을 줄지. 상품값, 배송비, 아니면 할인한 뒤의 금액.

## Excludes

- 이미 운영 중인 적립 제도. 적립금 기능이 맡고 있습니다.
- 쌓은 것을 쓰는 일. 적립금 사용에서 계획합니다.

## Uncertainty

바로 줄지 기다렸다 줄지 손님에게 물어보지 않았습니다. 어느 쪽을 덜 싫어할지는 짐작일 뿐입니다.
