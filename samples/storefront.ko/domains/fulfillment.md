---
uid: 3dfe4ceb-036c-4756-830c-d3fe2029c2ad
slug: domains/fulfillment
kind: domain
title: Fulfillment & Delivery
display_ko: 배송
display_en: Fulfillment & Delivery
description: "이 영역은 \"이 택배는 지금 어디 있고 언제 도착하나?\"라는 질문을 맡습니다. 창고에서 물건을 꺼내 택배사에 넘기고, 손님 손에 닿게 하고, 반품해야 할 때 다시 가져오는 것까지가 이 영역의 일입니다."
capabilities: [capabilities/carrier-integration, capabilities/return-pickup, capabilities/shipment-tracking, capabilities/shipping-fee, capabilities/warehouse-picking]
elements: [elements/cj-logistics, elements/delivery-status-log, elements/hanjin-express, elements/korea-post, elements/picking-list, elements/pickup-request, elements/shipping-fee-rule, elements/waybill]
relates: [domains/support]
relation_notes: { domains/support: "둘 다 반품을 다룹니다. 반품을 받을지는 고객지원이 판단하고, 배송 영역은 물건을 되가져오는 일만 맡습니다." }
---

# 배송

이 영역은 "이 택배는 지금 어디 있고 언제 도착하나?"라는 질문을 맡습니다. 창고에서 물건을 꺼내 택배사에 넘기고, 손님 손에 닿게 하고, 반품해야 할 때 다시 가져오는 것까지가 이 영역의 일입니다.

흐름은 이렇습니다. 주문이 확정되면 창고에서 피킹 목록을 만들고, 배송비 규칙이 요금을 정하고, 택배사 연동이 송장을 발급하고, 그때부터 배송 조회가 택배의 이동을 지켜봅니다. 반품이 정해지면 같은 연동으로 회수 기사를 부릅니다.

배송은 이 쇼핑몰이 다스리지 못하는 유일한 영역입니다. 언제 가져가고 어디서 멈출지는 택배사가 정하기 때문에, 여기 일의 대부분은 우리가 모르는 것을 솔직히 말하는 일입니다. CJ대한통운, 한진, 우체국의 상태 코드는 회사마다 이름도 뜻도 달라서, 쇼핑몰은 그것을 자기 말로 바꿔 적습니다. 발송, 배송 중, 배송 완료. 가장 흔한 사고도 그 틈에 있습니다. 송장은 나왔고 화면은 "발송"이라고 하는데, 택배는 아직 창고를 떠나지 않은 경우입니다.

경계는 반품에서 드러납니다. 반품을 받을지는 고객지원이, 돈을 돌려주는 일은 결제가 정하고, 이 영역은 물건의 이동만 책임집니다. 반품은 배송을 거꾸로 돌린 것도 아닙니다. 물건이 돌아오기 전에 환불할지를 결제 영역과 함께 먼저 정해야 합니다.

## Includes

- 물건을 꺼내 포장하고 택배사에 넘기는 일.
- 배송비, 운송장, 그리고 손님에게 보이는 택배의 진행 상황.
- 반품할 물건을 손님 집 앞에서 가져오는 일.

## Excludes

- 반품을 받아 줄지 정하는 일. 고객지원이 판단합니다.
- 재고 숫자. 이 영역은 상자를 옮기고, 숫자는 재고 영역이 지킵니다.

## Uncertainty

운송장이 나온 뒤 택배사가 처음 스캔할 때까지 얼마나 걸리는지 재 보지 않았습니다. 그 사이에는 화면이 사실과 다릅니다.
