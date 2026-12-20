---
uid: 399a8caa-c878-4fa3-bfc5-f8dbb2c14db4
slug: capabilities/product-detail
kind: capability
title: Product Detail Page
display_ko: 상품 상세
display_en: Product Detail Page
description: "가격, 옵션, 재고, 리뷰가 모두 모이는 유일한 페이지이고, 손님이 살지 말지를 실제로 정하는 곳입니다. 지킬 것은 하나입니다. 이 페이지에 보이는 내용과 주문서에서 청구하는 금액이 절대 어긋나면 안 됩니다."
domain: domains/catalog
dependencies: [capabilities/product-option, capabilities/product-pricing, capabilities/stock-tracking]
elements: []
relation_notes: { capabilities/product-option: "손님이 다른 색이나 사이즈를 고르면 페이지의 가격과 재고가 바뀝니다. 그 변형은 상품 옵션이 정합니다.", capabilities/product-pricing: "페이지의 가격은 판매가 관리에서 가져온 것이며, 결제할 금액과 절대 어긋나면 안 됩니다.", capabilities/stock-tracking: "페이지에 보이는 남은 재고는 재고 수량 관리가 계산한 판매 가능 수량입니다." }
---

# 상품 상세

가격, 옵션, 재고, 리뷰가 모두 모이는 유일한 페이지이고, 손님이 살지 말지를 실제로 정하는 곳입니다. 지킬 것은 하나입니다. 이 페이지에 보이는 내용과 주문서에서 청구하는 금액이 절대 어긋나면 안 됩니다.

## Includes

- 상품 하나의 가격, 옵션, 남은 재고, 사진, 리뷰를 한 페이지에 모으는 일.
- 손님이 다른 색이나 사이즈를 고르면 가격과 재고를 그에 맞게 바꿔 보여 주는 일.

## Excludes

- 가격을 정하거나 수량을 세는 일. 판매가 관리와 재고 수량 관리가 맡고, 여기서는 그 숫자를 옮겨 보여 줄 뿐입니다.
- 고른 상품을 결제할 때까지 담아 두는 일. 장바구니가 맡습니다.

## Uncertainty

페이지를 열어 둔 사이에 가격이 바뀔 수 있습니다. 열려 있는 페이지가 그 변화를 얼마나 빨리 알아채야 하는지는 정하지 못했습니다.
