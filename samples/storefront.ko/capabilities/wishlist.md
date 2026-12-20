---
uid: 9e91f313-a5fa-48d6-b7e9-f86e530d27f9
slug: capabilities/wishlist
kind: capability
title: Wishlist
display_ko: 찜 목록
display_en: Wishlist
description: "사지 않고도 상품을 손 닿는 곳에 둡니다. 손님에게는 잊지 않게 해 주는 메모이고, 쇼핑몰에는 수요를 알려 주는 신호입니다. 찜은 아무것도 약속하지 않습니다. 많이 찜했는데 팔리지 않는 상품은 가격이 문제라는 뜻일 때가 많습니다."
domain: domains/customer
relates: [capabilities/restock-alert]
elements: [elements/wishlist-entry]
relation_notes: { capabilities/restock-alert: "둘 다 손님이 원하지만 지금 사지 않는 상품을 기억합니다. 품절 상품이 돌아왔다고 알리려면 재입고 알림에 신청이 있어야 합니다." }
---

# 찜 목록

사지 않고도 상품을 손 닿는 곳에 둡니다. 손님에게는 잊지 않게 해 주는 메모이고, 쇼핑몰에는 수요를 알려 주는 신호입니다. 찜은 아무것도 약속하지 않습니다. 많이 찜했는데 팔리지 않는 상품은 가격이 문제라는 뜻일 때가 많습니다.

## Includes

- 상품을 찜하고 빼고, 찜한 상품의 지금 가격과 재고를 보여 주는 일.
- 상품마다 몇 번 찜했는지 세는 일.

## Excludes

- 품절된 상품이 다시 들어왔다고 알리는 일. 재입고 알림에 따로 신청해야 합니다.
- 이번에 사려고 고른 상품. 장바구니에 있습니다.

## Uncertainty

많이 찜했는데 팔리지 않을 때 가격은 가장 먼저 떠올린 이유일 뿐입니다. 손님에게 물어본 적은 없습니다.
