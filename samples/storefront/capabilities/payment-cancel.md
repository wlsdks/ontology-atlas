---
uid: 2743e491-ae47-4ed5-bc6f-d2ef8d369d73
slug: capabilities/payment-cancel
kind: capability
title: Payment Void
display_ko: 결제 취소
display_en: Payment Void
description: "Releases an authorisation that was never settled, so the money never moves at all, which is cheaper and faster than refunding settled money. This store reserves the word refund for after settlement and payment void for before, because calling both 'cancel' hides the difference."
domain: domains/payment
dependencies: [capabilities/payment-authorize]
elements: []
relation_notes: { capabilities/payment-authorize: "A void releases an authorisation that was never settled and is written next to the authorisation it undoes; without one there is nothing to release." }
---

# Payment Void

Releases an authorisation that was never settled, so the money never moves at all, which is cheaper and faster than refunding settled money. This store reserves the word refund for after settlement and payment void for before, because calling both 'cancel' hides the difference.

## Includes

- Releasing the whole hold when an order falls through before settlement.
- Writing the reversal next to the authorisation it undoes.

## Excludes

- Money already settled, which only Refund Processing can send back.
- Calling off the order itself, decided in Order Cancellation.

## Uncertainty

A released hold can linger on a shopper's card statement, and for how long is not something the store can see.
