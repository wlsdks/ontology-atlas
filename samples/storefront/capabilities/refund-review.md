---
uid: e0a97ec7-f022-4bee-85bf-6b590a1601ee
slug: capabilities/refund-review
kind: capability
title: Refund Review
display_ko: 환불 심사
display_en: Refund Review
description: "Decides whether the returned goods justify giving money back, and how much, before any money moves. Judgement must come before money because money, once out, is hard to recall; small amounts flow through automatically so human eyes go to the odd patterns."
domain: domains/support
dependencies: [capabilities/refund]
elements: []
relation_notes: { capabilities/refund: "Review sets whether money goes back and how much, and moving that money is left to Refund Processing." }
---

# Refund Review

Decides whether the returned goods justify giving money back, and how much, before any money moves. Judgement must come before money because money, once out, is hard to recall; small amounts flow through automatically so human eyes go to the odd patterns.

## Includes

- Comparing the stated reason with the goods that came back.
- Setting the amount, with any deduction for wear or shipping.

## Excludes

- Moving the money, left to Refund Processing.
- Fetching the goods, finished earlier by Return Pickup.

## Open questions

- Does a partial refund give back the points earned on the refunded items?
