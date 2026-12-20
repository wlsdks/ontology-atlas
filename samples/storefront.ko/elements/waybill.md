---
uid: a44e7a45-a7dc-4568-a732-dd5fc1e0c84f
slug: elements/waybill
kind: element
title: Waybill
display_ko: 운송장
display_en: Waybill
description: "택배사의 배송망을 지나 다시 쇼핑몰 화면까지 택배를 따라다니는 번호입니다. 주문번호는 쇼핑몰이 이 배송을 부르는 이름이고, 운송장 번호는 택배사가 부르는 이름입니다."
domain: domains/fulfillment
relates: [elements/delivery-status-log]
relation_notes: { elements/delivery-status-log: "둘 다 같은 택배를 따라갑니다. 운송장은 택배사 세계에서의 이름이고, 배송 상태 이력은 가는 길에 찍힌 스캔을 담습니다." }
---

# 운송장

택배사의 배송망을 지나 다시 쇼핑몰 화면까지 택배를 따라다니는 번호입니다. 주문번호는 쇼핑몰이 이 배송을 부르는 이름이고, 운송장 번호는 택배사가 부르는 이름입니다.

## Includes

- 번호 하나, 번호를 발급한 택배사, 그 번호를 붙인 상자.

## Excludes

- 가는 길에 찍힌 스캔. 배송 상태 이력에 모읍니다.

## Uncertainty

주문 하나를 두 상자로 나누면 번호도 둘입니다. 헷갈리지 않게 함께 보여 줄 방법은 정하지 않았습니다.
