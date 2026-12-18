---
uid: 5ce43a0e-ba89-4be6-ade7-e4ff73bdbf3f
slug: capabilities/payment-authorize
kind: capability
title: Payment Authorization
display_ko: 결제 승인
display_en: Payment Authorization
description: "쇼핑몰이 손님에게 무언가를 약속하기 전에, 결제 대행사(PG)에 그 금액을 보장해 달라고 요청합니다. 승인은 돈을 잡아 둔 것이지 받은 것이 아닙니다. 결제 영역에서 생기는 문제의 절반이 이 차이 하나에서 나옵니다."
domain: domains/payment
elements: [elements/bank-transfer, elements/card-payment, elements/payment-gateway, elements/payment-transaction, elements/virtual-account]
---

# 결제 승인

쇼핑몰이 손님에게 무언가를 약속하기 전에, 결제 대행사(PG)에 그 금액을 보장해 달라고 요청합니다. 승인은 돈을 잡아 둔 것이지 받은 것이 아닙니다. 결제 영역에서 생기는 문제의 절반이 이 차이 하나에서 나옵니다.

## Includes

- 결제 대행사(PG)에 금액을 보내고, 된다 안 된다는 답을 적어 두는 일.
- 물건이 나갈 때 잡아 둔 금액을 확정하는 일.

## Excludes

- 필요 없어진 승인을 풀어 주는 일. 결제 취소가 맡습니다.
- 승인받은 것을 주문으로 만드는 일. 주문 확정이 합니다.

## Uncertainty

잡아 둔 금액이 며칠이나 유지되는지는 카드마다 다르고, 쇼핑몰이 가진 목록에는 빠진 카드가 있습니다.
