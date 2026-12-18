---
uid: 49e9e960-77ef-44a9-aace-7b8fdc666737
slug: elements/checkout-draft
kind: element
title: Checkout Draft
display_ko: 주문서 초안
display_en: Checkout Draft
description: "The not-yet-committed order: chosen address, chosen coupon, chosen payment method, calculated total. When payment succeeds it hardens into the order record; when the shopper walks away it simply evaporates."
domain: domains/order
---

# Checkout Draft

The not-yet-committed order: chosen address, chosen coupon, chosen payment method, calculated total. When payment succeeds it hardens into the order record; when the shopper walks away it simply evaporates.

## Includes

- Address, coupon, payment method, and the total worked out from them.

## Excludes

- An order number, which appears only with the order record.

## Uncertainty

A shopper with two tabs open has two drafts, and which one should win is undecided.
