---
uid: 44cf0da0-4f09-4a02-a9ab-f79e6162ecac
slug: domains/order
kind: domain
title: Orders
display_ko: 주문
display_en: Orders
description: "이 영역은 \"이 주문은 지금 어떤 상태이고, 아직 무엇을 바꿀 수 있나?\"라는 질문을 맡습니다. 구경과 구매 사이의 선이 여기 있고, 그 선을 넘은 뒤 손님이 하는 모든 변경도 여기 있습니다. 취소, 일부 취소, 배송지 변경."
capabilities: [capabilities/cart, capabilities/checkout, capabilities/order-address-change, capabilities/order-cancel, capabilities/order-lookup, capabilities/order-notification, capabilities/order-partial-cancel, capabilities/order-placement]
elements: [elements/cart-session, elements/checkout-draft, elements/order-line-item, elements/order-number, elements/order-record, elements/order-status-log]
relates: [domains/fulfillment, domains/payment, domains/support]
relation_notes: { domains/fulfillment: "확정된 주문은 배송을 만듭니다. 주소 변경이나 취소 같은 변경은 택배가 나가기 전까지만 할 수 있습니다.", domains/payment: "주문은 결제를 부릅니다. 돈을 잡아 두고 돌려주는 일은 결제 영역이 하고, 주문 영역은 그것을 주문과 잇는 기록을 지킵니다.", domains/support: "배송 전 취소는 손님이 주문 영역에서 직접 하고, 배송 뒤 반품하려는 물건은 고객지원이 맡습니다." }
---

# 주문

이 영역은 "이 주문은 지금 어떤 상태이고, 아직 무엇을 바꿀 수 있나?"라는 질문을 맡습니다. 구경과 구매 사이의 선이 여기 있고, 그 선을 넘은 뒤 손님이 하는 모든 변경도 여기 있습니다. 취소, 일부 취소, 배송지 변경.

흐름은 이렇습니다. 상품을 장바구니에 담고, 주문서에서 금액과 주소를 확인하고, 주문하는 순간 선을 넘습니다. 그 뒤로 손님은 주문 조회로 들여다보고, 상태가 바뀔 때마다 알림을 받고, 택배가 떠나기 전까지는 주소를 바꾸거나, 취소하거나, 일부만 취소할 수 있습니다.

이 지도에서 주문만큼 많은 영역에 닿는 곳은 없습니다. 재고를 예약하고, 결제를 부르고, 배송을 만들고, 적립금을 쌓습니다. 주문 하나의 상태가 바뀌면 네 영역이 함께 움직입니다. 각 영역은 자기 일을 하고, 이 영역은 그것들을 한 줄로 꿰는 기록 하나를 지킵니다.

가장 어려운 것은 부분 취소입니다. 세 개 중 하나를 취소하면 모든 것이 한꺼번에 걸립니다. 배송비는 누가 내는지, 쿠폰의 최소 금액 조건이 깨져서 할인을 되돌려야 하는지, 이미 쌓인 적립금은 어떻게 되는지. 전체 취소는 쉽습니다. 부분 취소가 어렵습니다.

## Includes

- 장바구니에서 주문 확정까지의 단계.
- 주문의 재고, 결제, 배송, 적립금을 하나로 잇는 기록.
- 보내기 전의 변경. 전체 취소, 부분 취소, 배송지 변경.

## Excludes

- 돈을 잡아 두고 돌려주는 일. 결제 영역이 합니다.
- 배송이 끝난 뒤 돌려보내려는 물건. 고객지원이 이어받습니다.

## Uncertainty

주문을 언제까지 바꿀 수 있는지는 그날 물건을 얼마나 빨리 꺼내느냐에 달려 있습니다. 손님에게 몇 시까지라고 약속한 적은 없습니다.
