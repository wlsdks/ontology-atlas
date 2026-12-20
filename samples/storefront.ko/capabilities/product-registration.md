---
uid: 4937dbb9-9044-447f-a573-461d4ddd5c05
slug: capabilities/product-registration
kind: capability
title: Product Registration
display_ko: 상품 등록
display_en: Product Registration
description: "팔 수 있는 상품을 만듭니다. 이름, 설명, 사진을 넣고 카테고리 트리에 자리를 정합니다. 가격, 옵션, 재고는 그 뒤에 각각 다른 기능이 맡으므로 등록 자체는 가볍게 끝납니다."
domain: domains/catalog
dependencies: [capabilities/product-category]
elements: [elements/product-image-store, elements/product-record]
relation_notes: { capabilities/product-category: "상품 등록은 상품이 걸릴 카테고리 트리의 가지를 고릅니다. 그래서 트리가 먼저 있어야 합니다." }
---

# 상품 등록

팔 수 있는 상품을 만듭니다. 이름, 설명, 사진을 넣고 카테고리 트리에 자리를 정합니다. 가격, 옵션, 재고는 그 뒤에 각각 다른 기능이 맡으므로 등록 자체는 가볍게 끝납니다.

## Includes

- 상품 정보를 쓰고 원본 사진을 올리는 일.
- 카테고리 트리에서 상품을 둘 자리를 고르는 일.

## Excludes

- 색과 사이즈로 나누는 일. 다음 단계인 상품 옵션이 맡습니다.
- 첫 수량을 넣는 일. 재고는 입고 처리를 거쳐야만 생깁니다.

## Uncertainty

운영자 두 사람이 같은 물건을 두 번 등록할 수 있는데, 이를 걸러 낼 방법은 아직 합의하지 못했습니다.
