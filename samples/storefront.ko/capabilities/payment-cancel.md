---
uid: 2743e491-ae47-4ed5-bc6f-d2ef8d369d73
slug: capabilities/payment-cancel
kind: capability
title: Payment Void
display_ko: 결제 취소
display_en: Payment Void
description: "아직 확정되지 않은 승인을 풀어서 돈이 아예 움직이지 않게 합니다. 확정된 돈을 환불하는 것보다 싸고 빠릅니다. 이 쇼핑몰은 확정된 뒤에만 환불이라고 하고, 그 전에는 결제 취소라고 합니다. 둘 다 \"취소\"라고 부르면 차이가 가려지기 때문입니다."
domain: domains/payment
dependencies: [capabilities/payment-authorize]
elements: []
relation_notes: { capabilities/payment-authorize: "결제 취소는 정산되지 않은 승인을 풀어 주고, 되돌린 승인 옆에 기록됩니다. 승인이 없으면 풀어 줄 것도 없습니다." }
---

# 결제 취소

아직 확정되지 않은 승인을 풀어서 돈이 아예 움직이지 않게 합니다. 확정된 돈을 환불하는 것보다 싸고 빠릅니다. 이 쇼핑몰은 확정된 뒤에만 환불이라고 하고, 그 전에는 결제 취소라고 합니다. 둘 다 "취소"라고 부르면 차이가 가려지기 때문입니다.

## Includes

- 확정 전에 주문이 깨지면 잡아 둔 금액을 모두 푸는 일.
- 풀었다는 기록을 원래 승인 바로 옆에 남기는 일.

## Excludes

- 이미 확정된 돈. 환불 처리만 돌려줄 수 있습니다.
- 주문을 그만두기로 하는 일. 주문 취소에서 정합니다.

## Uncertainty

풀어 준 금액이 손님의 카드 내역에 한동안 남아 보일 수 있습니다. 얼마나 오래 남는지 쇼핑몰에서는 볼 수 없습니다.
