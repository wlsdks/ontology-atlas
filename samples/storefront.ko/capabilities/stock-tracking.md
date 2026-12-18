---
uid: 6a38a082-73c5-4edb-9750-06dbef8ea04d
slug: capabilities/stock-tracking
kind: capability
title: Stock Level Tracking
display_ko: 재고 수량 관리
display_en: Stock Level Tracking
description: "다른 모든 일이 기대는 질문 하나에 답합니다. 지금 이 상품을 몇 개 더 팔 수 있나? 입고는 더하고, 판매와 선점은 빼고, 취소는 되돌립니다. 정기적으로 실제 선반을 세어 원장을 바로잡는 것도 덤이 아니라 이 일의 일부입니다."
domain: domains/inventory
elements: [elements/stock-ledger]
---

# 재고 수량 관리

다른 모든 일이 기대는 질문 하나에 답합니다. 지금 이 상품을 몇 개 더 팔 수 있나? 입고는 더하고, 판매와 선점은 빼고, 취소는 되돌립니다. 정기적으로 실제 선반을 세어 원장을 바로잡는 것도 덤이 아니라 이 일의 일부입니다.

## Includes

- 재고 원장과 지금 잡혀 있는 수량으로 팔 수 있는 수를 계산하는 일.
- 선반과 원장을 비교하고, 다르면 차이를 재고 조정으로 남기는 일.

## Excludes

- 주문 하나를 위해 수량을 잡아 두는 일. 재고 선점이 맡습니다.
- 공급사에서 온 물건을 받으며 확인하는 일. 입고 처리가 맡습니다.

## Uncertainty

창고 전체를 얼마나 자주 세어야 하는지는 습관으로 정했을 뿐, 시험해 보지 않았습니다.
