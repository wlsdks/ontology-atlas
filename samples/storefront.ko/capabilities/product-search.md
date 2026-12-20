---
uid: 7dbe14e4-e368-441e-b021-e0dcdb88f831
slug: capabilities/product-search
kind: capability
title: Product Search
display_ko: 상품 검색
display_en: Product Search
description: "쇼핑몰이 안에서 쓰는 코드가 아니라 손님이 입력한 말로 상품을 찾습니다. 검색에 나오지 않으면 손님은 그 상품을 팔지 않는 쇼핑몰이라고 여깁니다. 그래서 띄어쓰기, 오타, 비슷한말을 받아 주는 것이 일의 대부분입니다."
domain: domains/catalog
dependencies: [capabilities/product-category]
elements: [elements/search-index]
relation_notes: { capabilities/product-category: "검색은 입력한 말을 카테고리와도 맞춰 보고 결과를 카테고리로 좁힙니다. 둘 다 카테고리 관리가 지키는 트리를 씁니다." }
---

# 상품 검색

쇼핑몰이 안에서 쓰는 코드가 아니라 손님이 입력한 말로 상품을 찾습니다. 검색에 나오지 않으면 손님은 그 상품을 팔지 않는 쇼핑몰이라고 여깁니다. 그래서 띄어쓰기, 오타, 비슷한말을 받아 주는 것이 일의 대부분입니다.

## Includes

- 오타가 섞인 말까지 상품 이름, 설명, 카테고리와 맞춰 보는 일.
- 찾은 상품의 순서를 정하고 카테고리로 좁혀 주는 일.

## Excludes

- 입력하지 않고 카테고리를 따라 내려가는 일. 카테고리 관리가 다듬어 둡니다.
- 손님이 찾지 않은 상품을 권하는 일. 연관 상품 추천이 맡습니다.

## Uncertainty

비슷한말 목록은 아무것도 나오지 않은 검색어를 보고 늘려 갑니다. 아직 무엇이 얼마나 빠져 있는지는 세어 보지 못했습니다.
