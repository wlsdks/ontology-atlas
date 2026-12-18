---
uid: a57188c8-0f4c-493b-9312-09ab8de715c9
slug: capabilities/tier-evaluation
kind: capability
title: Tier Evaluation
display_ko: 등급 산정
display_en: Tier Evaluation
description: "일정 기간 동안 산 내용을 보고 손님이 어느 등급인지 계산합니다."
domain: domains/loyalty
elements: []
---

# 등급 산정

일정 기간 동안 산 내용을 보고 손님이 어느 등급인지 계산합니다.

회원이 자기 주문을 직접 더해 봐도 같은 답이 나와야 합니다. 그래서 취소하거나 환불한 금액은 세지 않습니다. 여기서는 계산만 합니다. 기준 금액과 기간은 등급 산정 규칙을 따릅니다.

## Includes

- 정해진 기간에 확정된 구매를 더해서 해당하는 등급을 찾는 일.
- 환불로 합계가 줄면 다시 계산하는 일.

## Excludes

- 기준 금액을 바꾸는 일. 등급 산정 규칙에 적혀 있습니다.
- 등급을 보여 주고 혜택을 주는 일. 회원 등급이 맡습니다.

## Uncertainty

매일 밤 계산하면 더 공정하고, 한 달에 한 번 계산하면 회원이 덜 불안합니다. 어느 쪽으로 할지 정하지 않았습니다.
