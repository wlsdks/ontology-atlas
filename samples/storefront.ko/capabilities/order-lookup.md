---
uid: 047b1fed-ce05-49b1-8978-e30742bc3d03
slug: capabilities/order-lookup
kind: capability
title: Order Lookup
display_ko: 주문 조회
display_en: Order Lookup
description: "주문이 접수부터 배송 완료까지 어디쯤 왔는지, 손님이 사람에게 묻지 않고도 볼 수 있게 합니다. 이 페이지가 좋아질수록 문의가 줄어듭니다. 비회원도 주문번호와 연락처만 있으면 쓸 수 있어야 합니다."
domain: domains/order
dependencies: [capabilities/shipment-tracking]
elements: [elements/order-status-log]
relation_notes: { capabilities/shipment-tracking: "주문 조회는 상태마다 시각을 함께 보여 주지만, 택배가 지금 어디 있는지는 배송 조회가 알아냅니다." }
---

# 주문 조회

주문이 접수부터 배송 완료까지 어디쯤 왔는지, 손님이 사람에게 묻지 않고도 볼 수 있게 합니다. 이 페이지가 좋아질수록 문의가 줄어듭니다. 비회원도 주문번호와 연락처만 있으면 쓸 수 있어야 합니다.

## Includes

- 주문한 상품, 낸 금액, 거쳐 온 상태와 시각을 보여 주는 일.
- 주문번호와 연락처만으로 비회원도 볼 수 있게 하는 일.

## Excludes

- 택배가 어디 있는지 알아내는 일. 배송 조회가 알려 줍니다.
- 묻지 않아도 먼저 알리는 일. 주문 상태 알림이 맡습니다.

## Uncertainty

이 페이지 덕분에 문의가 줄어든다고 여기지만, 두 숫자를 견주어 본 적은 없습니다.
