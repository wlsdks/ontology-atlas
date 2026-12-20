---
uid: e9f0b080-7840-4f92-94c9-3dc5bb75c516
slug: capabilities/product-recommendation
kind: capability
title: Related Product Recommendation
display_ko: 연관 상품 추천
display_en: Related Product Recommendation
description: "실제로 함께 팔리고 함께 본 기록으로 다음에 볼 상품 줄을 채우고, 그 기록이 적으면 같은 카테고리의 상품으로 대신합니다. 품절된 상품을 이 줄에 계속 둘지는 아직 정하지 않았습니다."
domain: domains/catalog
dependencies: [capabilities/product-category]
relates: [capabilities/product-review]
elements: [elements/recommendation-rule]
relation_notes: { capabilities/product-category: "판매 기록이 없는 새 상품이면 같은 카테고리로 대신 채웁니다. 그 카테고리는 카테고리 관리가 지키는 트리에서 옵니다.", capabilities/product-review: "둘 다 상품 페이지에서 손님의 결정을 돕습니다. 추천은 함께 산 기록으로, 리뷰는 구매자가 남긴 말로 돕습니다." }
---

# 연관 상품 추천

실제로 함께 팔리고 함께 본 기록으로 다음에 볼 상품 줄을 채우고, 그 기록이 적으면 같은 카테고리의 상품으로 대신합니다. 품절된 상품을 이 줄에 계속 둘지는 아직 정하지 않았습니다.

## Includes

- 함께 사고 함께 본 기록을 바탕으로 이 줄에 놓을 상품을 고르는 일.
- 새로 들어와 기록이 없는 상품에는 같은 카테고리 상품을 대신 놓는 일.

## Excludes

- 입력한 말에 대한 검색 결과. 상품 검색이 순서를 매깁니다.
- 사람이 주제를 정해 고른 상품 모음. 기획전에서 만듭니다.

## Uncertainty

함께 산 기록이 몇 건은 되어야 믿을 만한지, 지금은 짐작으로 정해 두었습니다.
