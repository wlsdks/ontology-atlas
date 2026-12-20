---
uid: 23ebf680-08f5-4be9-be61-5677208e0032
slug: capabilities/installment
kind: capability
title: Instalment Payment
display_ko: 할부 결제
display_en: Instalment Payment
description: "Splits one card payment across months. What changes is what the shopper owes each month, not what the store receives; and an interest-free promotion is really a decision about who absorbs the interest."
domain: domains/payment
dependencies: [capabilities/payment-authorize]
elements: []
relation_notes: { capabilities/payment-authorize: "The chosen number of months is sent with the authorisation, and getting the amount approved is the same Payment Authorization step for every card." }
---

# Instalment Payment

Splits one card payment across months. What changes is what the shopper owes each month, not what the store receives; and an interest-free promotion is really a decision about who absorbs the interest.

## Includes

- Offering the numbers of months a card allows and sending the choice with the authorisation.
- Marking the orders on which the store carries the interest.

## Excludes

- Getting the amount approved, the same step in Payment Authorization for every card.
- Sums split inside a wallet's own app, seen here only as One-Tap Wallet Payment.

## Uncertainty

From which order amount an interest-free offer pays for itself has not been worked out.
