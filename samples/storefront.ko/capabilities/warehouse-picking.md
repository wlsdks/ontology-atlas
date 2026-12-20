---
uid: 1d11c6ef-c486-441e-ae73-2e24681b5c64
slug: capabilities/warehouse-picking
kind: capability
title: Warehouse Picking
display_ko: 출고 지시
display_en: Warehouse Picking
description: "확정된 주문을 창고에서 일하는 사람이 따라 걸을 수 있는 지시로 바꿉니다. 이 선반에서, 이만큼, 이 상자에. 피킹 리스트가 나온 뒤에는 주문을 되돌리는 비용이 크게 뜁니다. 그래서 배송지 변경과 주문 취소는 \"출고 전\"을 마감으로 삼습니다."
domain: domains/fulfillment
dependencies: [capabilities/stock-tracking]
elements: [elements/picking-list]
relation_notes: { capabilities/stock-tracking: "출고 중에 선반이 비어 있으면 재고 수량 관리가 수치를 바로잡습니다." }
---

# 출고 지시

확정된 주문을 창고에서 일하는 사람이 따라 걸을 수 있는 지시로 바꿉니다. 이 선반에서, 이만큼, 이 상자에. 피킹 리스트가 나온 뒤에는 주문을 되돌리는 비용이 크게 뜁니다. 그래서 배송지 변경과 주문 취소는 "출고 전"을 마감으로 삼습니다.

## Includes

- 확정된 주문 여러 건을 한 번에 돌 수 있게 묶고, 선반 순서대로 늘어놓는 일.
- 상자에 넣을 때마다 하나씩 확인하고 포장을 마치는 일.

## Excludes

- 택배 기사를 부르는 일. 포장이 끝난 상자를 택배사 연동이 접수합니다.
- 선반이 비어 있을 때 숫자를 바로잡는 일. 재고 수량 관리가 맡습니다.

## Uncertainty

한 번에 주문 몇 건씩 묶어 도는 것이 가장 좋은지, 창고에서 아직 시험하고 있습니다.
