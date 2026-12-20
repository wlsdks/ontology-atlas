---
uid: 4f1e5f2c-be53-4964-a739-569801cd3d56
slug: capabilities/loyalty-point
kind: capability
title: Loyalty Points
display_ko: 적립금
display_en: Loyalty Points
description: "쓴 돈의 일부를 이 쇼핑몰에서만 쓸 수 있는 적립금으로 돌려줍니다. 다음 구매를 부르는 할인인 셈이라서 마케팅 영역에 있습니다. 어려운 것은 적립금을 이미 써 버린 뒤에 주문이 취소됐을 때 도로 가져오는 일입니다."
domain: domains/marketing
dependencies: [capabilities/order-placement]
elements: [elements/point-ledger]
relation_notes: { capabilities/order-placement: "적립금은 구매 뒤에 쌓이고, 구매는 주문 확정에서 성립합니다. 그 주문이 취소되면 적립금도 회수합니다." }
---

# 적립금

쓴 돈의 일부를 이 쇼핑몰에서만 쓸 수 있는 적립금으로 돌려줍니다. 다음 구매를 부르는 할인인 셈이라서 마케팅 영역에 있습니다. 어려운 것은 적립금을 이미 써 버린 뒤에 주문이 취소됐을 때 도로 가져오는 일입니다.

## Includes

- 구매 뒤에 적립금을 쌓고, 바뀔 때마다 적립금 원장에 적는 일.
- 주문이 취소되면 그 주문으로 준 적립금을 도로 가져오는 일.

## Excludes

- 적립금이 곧 사라진다고 알리는 일. 소멸 정책에서 다룹니다.
- 쓴 금액에 따른 등급. 회원 등급이 맡습니다.

## Uncertainty

이미 쓴 적립금을 가져와야 할 때 잔액이 0보다 작아져도 되는지 정하지 않았습니다.
