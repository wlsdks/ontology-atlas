---
uid: c2acbad2-dd29-49b0-97f1-ae49875564c7
slug: capabilities/shipping-fee
kind: capability
title: Shipping Fee Policy
display_ko: 배송비 정책
display_en: Shipping Fee Policy
description: "택배비를 누가 얼마나 낼지, 손님이 합계를 보기 전에 정합니다. 무료 배송 기준 금액은 물류 규칙인 만큼 광고이기도 합니다. 부분 취소로 주문 금액이 기준 아래로 내려가면 배송비를 다시 따져야 합니다."
domain: domains/fulfillment
relates: [capabilities/coupon-issue]
elements: [elements/shipping-fee-rule]
relation_notes: { capabilities/coupon-issue: "둘 다 손님이 낼 배송비를 정합니다. 배송비 정책은 요금과 무료 배송 기준을 정하고, 무료 배송 쿠폰은 쿠폰 발급이 나눠 줍니다." }
---

# 배송비 정책

택배비를 누가 얼마나 낼지, 손님이 합계를 보기 전에 정합니다. 무료 배송 기준 금액은 물류 규칙인 만큼 광고이기도 합니다. 부분 취소로 주문 금액이 기준 아래로 내려가면 배송비를 다시 따져야 합니다.

## Includes

- 무료 배송 기준과 먼 지역의 추가 요금을 적용하는 일.
- 주문 금액이 바뀌면 배송비를 다시 계산하는 일.

## Excludes

- 돌려보내는 배송비를 누가 낼지. 반품 접수에서 밝힌 이유를 따릅니다.
- 무료 배송 쿠폰. 쿠폰 발급이 나눠 줍니다.

## Uncertainty

지금 기준 금액 때문에 손님이 하나를 더 담는지, 그냥 떠나는지 알지 못합니다.
