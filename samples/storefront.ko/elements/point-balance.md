---
uid: 78153c77-2892-4612-b3ad-e3da5fa85e40
slug: elements/point-balance
kind: element
title: Point Balance
display_ko: 적립금 잔액
display_en: Point Balance
description: "적립과 소멸을 모두 반영하고 나서, 손님이 지금 바로 쓸 수 있는 적립금입니다."
domain: domains/loyalty
---

# 적립금 잔액

적립과 소멸을 모두 반영하고 나서, 손님이 지금 바로 쓸 수 있는 적립금입니다.

기록이 아니라 계산한 결과입니다. 잔액이 이상해 보이면 원인은 적립금 원장에 있고, 잔액만 고치면 그 원인을 가리게 됩니다.

## Includes

- 숫자 하나. 쌓은 적립금에서 쓴 것과 사라진 것을 뺀 값입니다.

## Excludes

- 주문으로 받기로 했지만 아직 쓸 수 없는 적립금. 언제부터 쓸 수 있는지는 적립에서 정해야 합니다.

## Uncertainty

곧 사라질 금액을 옆에 함께 보여 줄지 정하지 않았습니다.
