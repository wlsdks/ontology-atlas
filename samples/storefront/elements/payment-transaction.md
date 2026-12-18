---
uid: 5fca125c-fcb9-4970-aab2-0d966aead07b
slug: elements/payment-transaction
kind: element
title: Payment Transaction Record
display_ko: 결제 거래 기록
display_en: Payment Transaction Record
description: "What the provider said and when: the store's own copy of the authorisation, capture and reversal. On the day the two ledgers disagree, this is the store's own record to hold up."
domain: domains/payment
---

# Payment Transaction Record

What the provider said and when: the store's own copy of the authorisation, capture and reversal. On the day the two ledgers disagree, this is the store's own record to hold up.

## Includes

- The provider's answer, its reference number, the amount and the time.

## Excludes

- The decision behind a reversal, found in the refund record or the cancelled order.

## Uncertainty

An answer that never arrived leaves no line, and such gaps show only at the monthly comparison.
