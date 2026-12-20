---
uid: db1497cb-32da-4db2-acaf-a1556289d956
slug: capabilities/shipment-tracking
kind: capability
title: Shipment Tracking
display_ko: 배송 조회
display_en: Shipment Tracking
description: "택배가 지금 어디 있는지 보여 주고, 택배사마다 다른 상태 코드를 쇼핑몰이 쓰는 한 가지 말로 옮깁니다. 모르는 위치를 지어낼 수는 없습니다. 택배사 소식이 끊기면 이틀째 소식이 없다는 사실을 \"배송 중\"이라는 말 뒤에 숨기지 않고, 마지막 소식이 얼마나 오래됐는지 보여 줍니다."
domain: domains/fulfillment
dependencies: [capabilities/carrier-integration]
elements: [elements/delivery-status-log]
relation_notes: { capabilities/carrier-integration: "배송 조회는 택배사의 상태 코드를 가게의 말로 옮깁니다. 그 코드를 각 택배사에서 받아 오는 일은 택배사 연동이 합니다." }
---

# 배송 조회

택배가 지금 어디 있는지 보여 주고, 택배사마다 다른 상태 코드를 쇼핑몰이 쓰는 한 가지 말로 옮깁니다. 모르는 위치를 지어낼 수는 없습니다. 택배사 소식이 끊기면 이틀째 소식이 없다는 사실을 "배송 중"이라는 말 뒤에 숨기지 않고, 마지막 소식이 얼마나 오래됐는지 보여 줍니다.

## Includes

- 택배사 코드를 발송, 배송 중, 배송 완료로 옮기는 일.
- 지금 상태 옆에 마지막으로 스캔한 시각을 보여 주는 일.

## Excludes

- 택배사에서 코드를 받아 오는 일. 택배사 연동이 맡습니다.
- 손님에게 소식을 보내는 일. 주문 상태 알림이 정합니다.

## Uncertainty

소식이 며칠 끊기면 분실로 볼지 정하지 못했습니다.
