---
uid: cb778b9d-9b2a-4411-9241-45fda9019512
slug: capabilities/tax-receipt
kind: capability
title: Tax Receipt Issuing
display_ko: 현금영수증 발행
display_en: Tax Receipt Issuing
description: "Issues the document a shopper needs for their own tax records after a cash or bank-transfer payment, which is a legal obligation rather than a feature. When the payment is reversed the issued receipt must be voided too, or the books disagree at year-end."
domain: domains/payment
dependencies: [capabilities/payment-authorize]
elements: []
relation_notes: { capabilities/payment-authorize: "A receipt is issued after a cash or bank-transfer payment and must be voided when that payment is reversed, so it cannot stand without the payment behind it." }
---

# Tax Receipt Issuing

Issues the document a shopper needs for their own tax records after a cash or bank-transfer payment, which is a legal obligation rather than a feature. When the payment is reversed the issued receipt must be voided too, or the books disagree at year-end.

## Includes

- Issuing a receipt for a cash-like payment to the number the shopper gives.
- Voiding that receipt when the payment is reversed.

## Excludes

- Card payments, for which the card slip already serves as proof.
- Returning the money itself, the job of Refund Processing.

## Uncertainty

After a partial refund, whether to correct the receipt or issue a new one needs an accountant's answer.
