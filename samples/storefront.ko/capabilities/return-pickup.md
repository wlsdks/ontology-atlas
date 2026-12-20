---
uid: ac84cdf7-3a20-4093-b818-0e92d9717b95
slug: capabilities/return-pickup
kind: capability
title: Return Pickup
display_ko: 반품 회수
display_en: Return Pickup
description: "이미 배송한 물건을 가져오도록 택배 기사를 손님 집 앞으로 보냅니다. 방향이 반대인 배송입니다. 어려운 점은 출발지가 손님 집 앞이라는 것입니다. 상자가 없었다면 아무 소식 없이 넘기지 말고 회수 실패로 기록해야 합니다."
domain: domains/fulfillment
dependencies: [capabilities/carrier-integration]
elements: [elements/pickup-request]
relation_notes: { capabilities/carrier-integration: "회수는 반대 방향의 배송입니다. 택배사 예약은 택배사 연동을 거칩니다." }
---

# 반품 회수

이미 배송한 물건을 가져오도록 택배 기사를 손님 집 앞으로 보냅니다. 방향이 반대인 배송입니다. 어려운 점은 출발지가 손님 집 앞이라는 것입니다. 상자가 없었다면 아무 소식 없이 넘기지 말고 회수 실패로 기록해야 합니다.

## Includes

- 손님 주소로 택배 기사를 예약하고, 물건이 창고에 돌아올 때까지 따라가는 일.
- 회수에 실패하면 이유를 남기고 다시 예약하는 일.

## Excludes

- 반품을 받아 주기로 하는 일. 반품 접수에서 먼저 정합니다.
- 돌아온 물건을 살펴보는 일. 환불 심사가 맡습니다.

## Uncertainty

몇 번 실패하면 회수를 그만둘지 정해 두지 않았습니다.
