---
uid: fb15b2d5-ae3c-48f2-8d44-3a885fb085cf
slug: capabilities/product-pricing
kind: capability
title: Price Management
display_ko: 판매가 관리
display_en: Price Management
description: "정가와 할인가를 정하고, 바뀔 때마다 기록을 남겨서 지난 주문의 금액도 설명할 수 있게 합니다. 가격은 상품과 시점이 짝을 이룬 값입니다. 그래서 주문마다 그때의 가격을 복사해 고정해 둡니다."
domain: domains/catalog
dependencies: [capabilities/product-registration]
elements: [elements/price-history]
relation_notes: { capabilities/product-registration: "가격은 상품이 등록된 뒤에야 정합니다. 상품 등록이 가격을 별도 기능에 맡기기 때문입니다." }
---

# 판매가 관리

정가와 할인가를 정하고, 바뀔 때마다 기록을 남겨서 지난 주문의 금액도 설명할 수 있게 합니다. 가격은 상품과 시점이 짝을 이룬 값입니다. 그래서 주문마다 그때의 가격을 복사해 고정해 둡니다.

## Includes

- SKU마다의 정가와 할인가, 그리고 그 가격이 적용되는 시각.
- 가격이 바뀔 때마다 가격 변경 이력에 한 줄을 더하는 일.

## Excludes

- 시간을 정해 두고 잠깐 내리는 값. 타임세일이 기본 가격 위에 얹었다가 다시 걷어 냅니다.
- 사는 사람에 따라 달라지는 할인. 쿠폰 사용과 회원 등급이 계산합니다.

## Uncertainty

원가보다 낮은 가격을 누가 승인할 수 있는지 아직 합의하지 못했습니다.
