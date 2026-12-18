---
uid: 78153c77-2892-4612-b3ad-e3da5fa85e40
slug: elements/point-balance
kind: element
title: Point Balance
display_ko: 적립금 잔액
display_en: Point Balance
description: "What a shopper can spend right now, after accrual and expiry are applied."
domain: domains/loyalty
---

# Point Balance

What a shopper can spend right now, after accrual and expiry are applied.

It is a result, not a record. When it looks wrong, the cause is in the point ledger, and changing the balance alone would only hide it.

## Includes

- One number: earned points minus spent and expired ones.

## Excludes

- Points promised for an order but not spendable yet, a timing that Points Accrual has to settle.

## Uncertainty

Whether shoppers should also see how much is about to expire next to it is undecided.
