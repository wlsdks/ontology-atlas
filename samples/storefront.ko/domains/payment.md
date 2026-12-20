---
uid: 95abc534-2507-4b7e-b07e-d0fcccdfb74b
slug: domains/payment
kind: domain
title: Payments
display_ko: 결제
display_en: Payments
description: "이 영역은 \"돈은 지금 어디 있나?\"라는 질문을 맡습니다. 받았는지, 잡아 두기만 했는지, 돌려줬는지. 돈을 받고, 주문이 확정될 때까지 잡아 두고, 주문이 깨지면 돌려줍니다."
capabilities: [capabilities/installment, capabilities/payment-authorize, capabilities/payment-cancel, capabilities/refund, capabilities/tax-receipt, capabilities/wallet-payment]
elements: [elements/bank-transfer, elements/card-payment, elements/kakao-pay, elements/naver-pay, elements/payment-gateway, elements/payment-transaction, elements/refund-record, elements/toss-pay, elements/virtual-account]
relates: [domains/support]
relation_notes: { domains/support: "돈을 돌려줄지는 고객지원이 심사하고, 결제 영역은 결정된 환불을 실제 돈으로 처리합니다." }
---

# 결제

이 영역은 "돈은 지금 어디 있나?"라는 질문을 맡습니다. 받았는지, 잡아 두기만 했는지, 돌려줬는지. 돈을 받고, 주문이 확정될 때까지 잡아 두고, 주문이 깨지면 돌려줍니다.

흐름은 이렇습니다. 결제 승인이 첫 단계이고, 금액을 잡아 둡니다. 카드 할부와 카카오페이, 네이버페이, 토스 같은 간편결제가 모두 같은 승인으로 모입니다. 확정 전에 주문이 깨지면 승인 취소가 잡아 둔 금액을 풀고, 확정 뒤에 되돌리면 환불이 돈을 돌려주고, 증빙이 필요하면 현금영수증을 발행합니다.

돈을 받는 순간과 확정하는 순간은 다릅니다. 카드는 승인으로 금액을 잡아 두고, 물건이 나갈 때에야 확정됩니다. 이 영역의 질문은 대부분 그 틈에 있습니다. 승인했는데 재고가 없다면? 확정 전에 부분 취소가 온다면? 택배가 준비되기 전에 승인이 만료된다면? 마지막이 여기서 가장 흔한 사고입니다. 배송이 밀리는 동안 잡아 둔 금액이 조용히 풀리고, 받을 돈 없이 물건이 나갑니다.

환불은 결제를 거꾸로 한 것이 아닙니다. 원래 결제 수단으로 돌려주는 것이 원칙이지만, 그 카드가 이미 해지되었을 수 있고, 그때부터는 결제가 아니라 정산 문제입니다. 경계도 같은 식으로 그어집니다. 돈을 돌려줄지는 고객지원의 심사가 정하고, 이 영역은 정해진 환불을 실제 돈으로 실행합니다.

## Includes

- 주문의 돈을 잡아 두고, 확정하고, 풀고, 돌려주는 일.
- 모든 결제 방법. 카드, 할부, 간편결제, 계좌이체, 가상계좌.
- 손님이 세금 신고에 쓸 영수증.

## Excludes

- 환불해 줘야 하는 경우인지. 고객지원이 판단합니다.
- 주문에 어떤 할인이 붙는지. 마케팅이 정한 규칙을 따릅니다.

## Uncertainty

잡아 둔 금액이 풀린 뒤에 나간 주문은 그때그때 하나씩 발견합니다. 얼마나 자주 일어나는지는 모릅니다.
