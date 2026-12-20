---
uid: 7b04ff83-d51a-4337-b388-1b01b975e642
slug: capabilities/order-address-change
kind: capability
title: Delivery Address Change
display_ko: 배송지 변경
display_en: Delivery Address Change
description: "무엇을 샀는지, 얼마를 냈는지는 건드리지 않고 진행 중인 주문이 갈 곳만 바꿉니다. 중요한 것은 마감입니다. 창고에서 물건을 꺼내기 전에는 되고, 그 뒤에는 안 됩니다. 새 주소는 오타가 들어가지 않게 배송지 주소록에서 고릅니다."
domain: domains/order
dependencies: [capabilities/address-book]
relates: [capabilities/warehouse-picking]
elements: []
relation_notes: { capabilities/address-book: "새 주소는 오타를 막기 위해 배송지 주소록에서 고릅니다. 그래서 변경하려면 저장된 배송지가 있어야 합니다.", capabilities/warehouse-picking: "출고 지시가 이 변경의 마감을 정합니다. 상자를 집기 전까지는 주소를 바꿀 수 있고, 그 뒤에는 바꿀 수 없습니다." }
---

# 배송지 변경

무엇을 샀는지, 얼마를 냈는지는 건드리지 않고 진행 중인 주문이 갈 곳만 바꿉니다. 중요한 것은 마감입니다. 창고에서 물건을 꺼내기 전에는 되고, 그 뒤에는 안 됩니다. 새 주소는 오타가 들어가지 않게 배송지 주소록에서 고릅니다.

## Includes

- 아직 꺼내지 않은 주문의 주소를 바꾸는 일.
- 물건을 꺼내기 시작했으면 이유를 알리고 바꿔 주지 않는 일.

## Excludes

- 저장한 배송지를 정리하는 일. 배송지 주소록에서 합니다.
- 이미 길에 오른 택배의 행선지를 바꾸는 일. 택배사만 할 수 있습니다.

## Uncertainty

새 주소의 배송비가 더 비싸면 어떻게 할지 정하지 못했습니다. 이 변경은 결제를 건드리지 않아야 하기 때문입니다.
