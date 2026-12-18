---
uid: 3e928544-81c9-48ec-8188-2dadaf6ab62c
slug: capabilities/carrier-integration
kind: capability
title: Carrier Integration
display_ko: 택배사 연동
display_en: Carrier Integration
description: "포장을 마친 택배를 CJ대한통운, 한진택배, 우체국택배 중 한 곳에 넘기고, 운송장 번호와 택배사가 알려 오는 상태 변화를 모두 받아 옵니다. 택배사마다 다른 말을 쇼핑몰의 말로 옮기는 일은 여기가 아니라 배송 조회가 맡습니다."
domain: domains/fulfillment
elements: [elements/cj-logistics, elements/hanjin-express, elements/korea-post, elements/waybill]
---

# 택배사 연동

포장을 마친 택배를 CJ대한통운, 한진택배, 우체국택배 중 한 곳에 넘기고, 운송장 번호와 택배사가 알려 오는 상태 변화를 모두 받아 옵니다. 택배사마다 다른 말을 쇼핑몰의 말로 옮기는 일은 여기가 아니라 배송 조회가 맡습니다.

## Includes

- 택배사 세 곳 중 한 곳에 배송을 접수하고 운송장 번호를 저장하는 일.
- 택배사가 보낸 스캔 기록을 보낸 그대로 받는 일.

## Excludes

- 손님에게 배송비를 받는 일. 배송비 정책이 금액을 정합니다.
- 상자를 준비하는 일. 접수하기 전에 출고 지시가 끝냅니다.

## Uncertainty

택배사가 말없이 새 상태 코드를 쓸 수 있습니다. 우리 쪽에서 얼마나 빨리 알아챌지는 장담하지 못합니다.
