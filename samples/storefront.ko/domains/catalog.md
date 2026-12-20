---
uid: 2af513d5-3423-4a24-9fe2-85fecaab807d
slug: domains/catalog
kind: domain
title: Product Catalog
display_ko: 상품
display_en: Product Catalog
description: "이 영역은 질문 하나를 맡습니다. 손님에게 무엇을 보여 주는가? 이 티셔츠가 오늘 얼마인지, 어떤 색과 사이즈가 있는지, 어느 카테고리에 있는지, 먼저 산 사람들이 뭐라고 했는지. 손님이 사기로 마음먹기 전에 보는 것은 모두 여기서 정해집니다."
capabilities: [capabilities/product-category, capabilities/product-detail, capabilities/product-option, capabilities/product-pricing, capabilities/product-recommendation, capabilities/product-registration, capabilities/product-review, capabilities/product-search]
elements: [elements/category-tree, elements/price-history, elements/product-image-store, elements/product-record, elements/recommendation-rule, elements/review-record, elements/search-index, elements/sku]
relates: [domains/inventory, domains/marketing]
relation_notes: { domains/inventory: "둘 다 같은 상품을 다룹니다. 상품 영역은 그것이 무엇인지, 재고 영역은 몇 개 남았는지 말하고, 품절 상품을 화면에 어떻게 보일지는 상품 영역의 몫입니다.", domains/marketing: "둘 다 구매 전에 손님이 보는 것을 만듭니다. 상품 영역은 평소 가격을 정하고, 마케팅은 지금 살 이유를 줍니다." }
---

# 상품

이 영역은 질문 하나를 맡습니다. 손님에게 무엇을 보여 주는가? 이 티셔츠가 오늘 얼마인지, 어떤 색과 사이즈가 있는지, 어느 카테고리에 있는지, 먼저 산 사람들이 뭐라고 했는지. 손님이 사기로 마음먹기 전에 보는 것은 모두 여기서 정해집니다.

일은 운영자 쪽에서 시작합니다. 상품을 등록하고, 카테고리에 넣고, 색과 사이즈 같은 옵션을 붙이고, 가격을 정합니다. 그다음이 손님 쪽입니다. 검색이나 카테고리로 상품을 찾고, 상세 페이지에서 만나고, 그 옆에 관련 상품 추천과 리뷰가 붙습니다.

여기서 가장 자주 다투는 질문은 "같은 상품인가?"입니다. 다른 색 티셔츠는 한 상품의 옵션일 수도, 따로 된 상품일 수도 있고, 답에 따라 재고 수, 리뷰, 검색 결과가 모두 달라집니다. 이 쇼핑몰의 규칙은 이렇습니다. 따로 팔고 따로 센다면 따로 된 상품입니다.

경계는 이렇게 나뉩니다. 상품이 무엇인지는 이 영역이, 몇 개 남았는지는 재고 영역이, 왜 지금 사야 하는지는 마케팅이 말합니다. 하나 조심할 점이 있습니다. 가격은 상품이 아니라 어느 시점의 상품에 붙습니다. 주문 영역이 환불을 바르게 계산하려면 어제 산 사람이 실제로 낸 값을 알아야 하기 때문입니다.

## Includes

- 사기 전에 보이는 모든 것. 상품 이름과 사진, 옵션, 오늘 가격, 카테고리 안의 자리.
- 상품이 눈에 띄게 하는 일. 검색, 카테고리로 둘러보기, 연관 상품 줄.
- 먼저 산 사람들이 남긴 글과, 그 글에서 계산한 별점.

## Excludes

- 몇 개 더 팔 수 있는지. 재고 영역이 답합니다.
- 지금 사야 할 이유가 되는 쿠폰, 세일, 기획전. 마케팅이 만듭니다.

## Uncertainty

티셔츠 세 장 묶음처럼 하나로 파는 세트를 "같은 상품" 규칙으로 어떻게 볼지는 아직 정하지 못했습니다.
