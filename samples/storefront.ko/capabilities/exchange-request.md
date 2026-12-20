---
uid: 222b71f2-29d1-45c1-b1f4-d293e8a998fd
slug: capabilities/exchange-request
kind: capability
title: Exchange Request
display_ko: 교환 접수
display_en: Exchange Request
description: "반품 회수와 재발송을 한 건으로 묶어서, 돈은 움직이지 않고 손님은 다른 물건을 받게 합니다. 바꿔 줄 물건이 품절이면 교환이 성립하지 않으니 반품과 환불로 바꿔야 합니다."
domain: domains/support
dependencies: [capabilities/return-pickup, capabilities/stock-reservation]
elements: [elements/exchange-record]
relation_notes: { capabilities/return-pickup: "교환은 반품 회수와 재발송을 한 건으로 묶습니다. 그래서 예전 상품은 반품 회수의 기사 방문으로 돌아옵니다.", capabilities/stock-reservation: "교환은 바꿔 줄 상품이 재고에 있고 따로 잡혀 있을 때만 성립합니다. 그 잡아 두기는 재고 선점이 합니다." }
---

# 교환 접수

반품 회수와 재발송을 한 건으로 묶어서, 돈은 움직이지 않고 손님은 다른 물건을 받게 합니다. 바꿔 줄 물건이 품절이면 교환이 성립하지 않으니 반품과 환불로 바꿔야 합니다.

## Includes

- 바꿔 줄 물건이 있는지 확인하고 따로 잡아 두는 일.
- 돌아오는 택배와 나가는 택배를 둘 다 따라가는 일.

## Excludes

- 값이 다른 물건으로 바꾸는 일. 반품하고 새로 주문해야 합니다.
- 물건을 돌려보내고 돈을 받는 일. 반품 접수로 엽니다.

## Uncertainty

원래 물건이 돌아오기 전에 새 물건을 보내도 될지는 손님을 믿고 그때그때 정합니다.
