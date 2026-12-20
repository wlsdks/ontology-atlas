---
uid: b9b41e37-7feb-45ea-b34d-79703e28857b
slug: capabilities/stock-receiving
kind: capability
title: Goods Receiving
display_ko: 입고 처리
display_en: Goods Receiving
description: "공급사에서 실제로 도착한 물건을 세고, 발주한 내용과 맞춰 보면서 판매 단위별로 장부에 올립니다. 그래야 재고가 계획이 아니라 선반에 있는 실제 수량과 맞습니다. 세지 않고 발주 수량을 그대로 올리면 있지도 않은 재고가 생기고, 몇 주 뒤에 보낼 수 없는 주문이 되어 돌아옵니다."
domain: domains/inventory
dependencies: [capabilities/product-option]
elements: [elements/purchase-order]
relation_notes: { capabilities/product-option: "입고 처리는 들어온 물건을 판매 단위별로 기록합니다. 그 단위가 상품 옵션이 정한 SKU입니다." }
---

# 입고 처리

공급사에서 실제로 도착한 물건을 세고, 발주한 내용과 맞춰 보면서 판매 단위별로 장부에 올립니다. 그래야 재고가 계획이 아니라 선반에 있는 실제 수량과 맞습니다. 세지 않고 발주 수량을 그대로 올리면 있지도 않은 재고가 생기고, 몇 주 뒤에 보낼 수 없는 주문이 되어 돌아옵니다.

## Includes

- 도착한 물건을 발주서와 맞춰 세고, 센 만큼만 장부에 올리는 일.
- 모자라거나 남거나 깨진 것을 적어 공급사에 보상을 요구할 수 있게 하는 일.

## Excludes

- 손님이 돌려보낸 물건. 반품 회수를 거쳐 들어옵니다.
- 나가는 물건을 어떤 순서로 꺼낼지. 출고 지시가 짭니다.

## Uncertainty

많이 들어온 날 일부만 세면 빠르겠지만, 실수가 얼마나 새어 나갈지 알지 못합니다.
