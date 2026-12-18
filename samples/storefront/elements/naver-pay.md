---
uid: 94cce5c7-e7bd-4491-b620-5e341b7c40e5
slug: elements/naver-pay
kind: element
title: NaverPay Integration
display_ko: 네이버페이 연동
display_en: NaverPay Integration
description: "The wallet integration for NaverPay: its own approval screen, its own contract, its own settlement cycle. When it fails, only the NaverPay button fails; one integration per wallet keeps a partial outage partial."
domain: domains/payment
---

# NaverPay Integration

The wallet integration for NaverPay: its own approval screen, its own contract, its own settlement cycle. When it fails, only the NaverPay button fails; one integration per wallet keeps a partial outage partial.

## Includes

- This wallet's button, its approval request, and its yes or no.

## Excludes

- Points the wallet gives its own users, which never enter the store's point ledger.

## Uncertainty

When the button fails, whether shoppers switch to another method or give up is not known.
