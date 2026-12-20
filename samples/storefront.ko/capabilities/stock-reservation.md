---
uid: 03c839c5-318a-4165-939a-94645aba831f
slug: capabilities/stock-reservation
kind: capability
title: Stock Reservation
display_ko: 재고 선점
display_en: Stock Reservation
description: "결제가 진행 중인 주문의 수량을 잡아 두어서, 손님 두 명이 마지막 하나를 같이 살 수 없게 합니다. 이 기능은 결국 언제 잡느냐는 질문입니다. 이 쇼핑몰은 결제를 시작할 때 잡고, 정해진 시간이 지나면 자동으로 풉니다. 그 시간을 얼마로 할지는 아직 어림잡은 값입니다."
domain: domains/inventory
dependencies: [capabilities/stock-tracking]
elements: [elements/stock-hold]
relation_notes: { capabilities/stock-tracking: "선점한 수량은 재고 수량 관리가 지키는 합계에서 빠집니다. 합계가 틀리면 두 손님이 같은 마지막 하나를 살 수 있습니다." }
---

# 재고 선점

결제가 진행 중인 주문의 수량을 잡아 두어서, 손님 두 명이 마지막 하나를 같이 살 수 없게 합니다. 이 기능은 결국 언제 잡느냐는 질문입니다. 이 쇼핑몰은 결제를 시작할 때 잡고, 정해진 시간이 지나면 자동으로 풉니다. 그 시간을 얼마로 할지는 아직 어림잡은 값입니다.

## Includes

- 결제를 시작하면 수량을 잡고, 주문이 확정되면 판매로 바꾸는 일.
- 결제가 실패하거나 너무 오래 걸리면 다시 풀어 주는 일.

## Excludes

- 장바구니에 담기만 한 상품. 아무것도 잡아 두지 않습니다.
- 잡은 만큼을 빼고 남은 전체 수량. 재고 수량 관리가 지킵니다.

## Uncertainty

가상계좌 입금을 기다리는 주문은 더 오래 잡아 줘야 하는지 결론을 내지 못했습니다.
