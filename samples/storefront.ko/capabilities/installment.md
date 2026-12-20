---
uid: 23ebf680-08f5-4be9-be61-5677208e0032
slug: capabilities/installment
kind: capability
title: Instalment Payment
display_ko: 할부 결제
display_en: Instalment Payment
description: "카드 결제 한 번을 여러 달로 나눕니다. 달라지는 것은 손님이 매달 낼 금액이지 쇼핑몰이 받는 금액이 아닙니다. 무이자 행사는 결국 그 이자를 누가 떠안을지 정하는 일입니다."
domain: domains/payment
dependencies: [capabilities/payment-authorize]
elements: []
relation_notes: { capabilities/payment-authorize: "고른 할부 개월 수는 승인 요청에 함께 실려 갑니다. 금액을 승인받는 일은 어느 카드든 같은 결제 승인 단계입니다." }
---

# 할부 결제

카드 결제 한 번을 여러 달로 나눕니다. 달라지는 것은 손님이 매달 낼 금액이지 쇼핑몰이 받는 금액이 아닙니다. 무이자 행사는 결국 그 이자를 누가 떠안을지 정하는 일입니다.

## Includes

- 카드마다 가능한 개월 수를 보여 주고, 고른 개월 수를 승인 요청에 함께 보내는 일.
- 이자를 쇼핑몰이 떠안는 주문을 표시해 두는 일.

## Excludes

- 금액을 승인받는 일. 어떤 카드든 결제 승인에서 똑같이 합니다.
- 간편결제 앱 안에서 나눠 내는 것. 여기서는 간편결제 한 건으로만 보입니다.

## Uncertainty

주문 금액이 얼마는 넘어야 무이자 행사가 손해가 아닌지 계산해 보지 않았습니다.
