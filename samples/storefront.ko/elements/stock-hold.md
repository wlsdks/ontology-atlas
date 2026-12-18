---
uid: 1a0cb00c-fb28-41c2-8788-32afa5cb8f14
slug: elements/stock-hold
kind: element
title: Stock Hold
display_ko: 재고 홀드
display_en: Stock Hold
description: "진행 중인 주문을 위해 수량을 잠깐 잡아 둔 것입니다. 주문이 끝내 확정되지 않으면 저절로 풀립니다."
domain: domains/inventory
---

# 재고 홀드

진행 중인 주문을 위해 수량을 잠깐 잡아 둔 것입니다. 주문이 끝내 확정되지 않으면 저절로 풀립니다.

물건은 선반에 그대로 있고, 팔 수 있는 수만 줄어듭니다.

## Includes

- 진행 중인 주문, SKU, 수량, 저절로 풀리는 시각.

## Excludes

- 팔린 뒤에 완전히 줄어드는 수량. 재고 원장에 적습니다.

## Uncertainty

손님이 카드 번호를 입력하는 사이에 풀려 버리는 일이 얼마나 되는지 세어 보지 않았습니다.
