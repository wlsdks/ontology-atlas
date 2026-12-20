---
uid: 66df0642-1f73-4ab6-9943-7ee8ff2d793d
slug: elements/order-line-item
kind: element
title: Order Line Item
display_ko: 주문 상품 항목
display_en: Order Line Item
description: "주문 하나에 든 SKU 하나이고, 오늘 가격이 아니라 실제로 산 가격을 갖습니다. 가격을 이렇게 고정해 두지 않으면, 오늘 가격을 바꿀 때 지난달 영수증까지 소리 없이 바뀝니다."
domain: domains/order
dependencies: [elements/sku]
relation_notes: { elements/sku: "주문 상품 항목은 주문 하나 안의 SKU 하나를, 산 가격과 함께 담습니다. 항목이 가리키는 SKU가 없으면 무엇을 샀는지 알 수 없습니다." }
---

# 주문 상품 항목

주문 하나에 든 SKU 하나이고, 오늘 가격이 아니라 실제로 산 가격을 갖습니다. 가격을 이렇게 고정해 두지 않으면, 오늘 가격을 바꿀 때 지난달 영수증까지 소리 없이 바뀝니다.

## Includes

- SKU, 수량, 낸 가격, 그 상품 몫의 할인 금액.

## Excludes

- 같은 상품의 오늘 가격. 가격 변경 이력의 마지막 줄입니다.

## Uncertainty

정액 쿠폰을 상품마다 나누면 몇 원이 남습니다. 그 몇 원을 어디에 붙일지 규칙이 필요합니다.
