---
uid: 5ce43a0e-ba89-4be6-ade7-e4ff73bdbf3f
slug: capabilities/payment-authorize
kind: capability
title: Payment Authorization
display_ko: 결제 승인
display_en: Payment Authorization
description: "Asks the payment provider to guarantee the amount before the store promises anything to the shopper. An authorisation is money held, not money received, and that one distinction produces half of this area's problems."
domain: domains/payment
elements: [elements/bank-transfer, elements/card-payment, elements/payment-gateway, elements/payment-transaction, elements/virtual-account]
---

# Payment Authorization

Asks the payment provider to guarantee the amount before the store promises anything to the shopper. An authorisation is money held, not money received, and that one distinction produces half of this area's problems.

## Includes

- Sending the amount to the provider and recording its yes or no.
- Settling the held amount when the goods go out.

## Excludes

- Letting go of a hold that is no longer needed, which is Payment Void.
- Turning the approval into an order, done by Order Placement.

## Uncertainty

How long a hold lasts differs from card to card, and the store's list of those limits is incomplete.
