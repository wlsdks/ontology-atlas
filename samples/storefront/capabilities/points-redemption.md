---
uid: 1d55c6ee-c0ef-49a4-8cb7-5ac3a0636d43
slug: capabilities/points-redemption
kind: capability
title: Points Redemption
display_ko: 적립금 사용
display_en: Points Redemption
description: "Lets a shopper spend points at checkout, alongside or instead of money. It leans on payment authorization for one reason: deducting points before a failed card approval looks, to the shopper, like points vanishing for nothing. Minimum spend, coupon stacking, and partial-cancel refund order are still open."
domain: domains/loyalty
dependencies: [capabilities/payment-authorize]
elements: []
relation_notes: { capabilities/payment-authorize: "Deducting points before a failed card approval looks, to the shopper, like points vanishing for nothing, so points are handed back if the card is refused." }
---

# Points Redemption

Lets a shopper spend points at checkout, alongside or instead of money. It leans on payment authorization for one reason: deducting points before a failed card approval looks, to the shopper, like points vanishing for nothing. Minimum spend, coupon stacking, and partial-cancel refund order are still open.

## Includes

- Choosing how many points to use and lowering what is left to pay.
- Handing the points back if the card is refused.

## Excludes

- Trading points for a listed gift, offered in the Reward Catalog.
- Setting how long points last, the subject of Expiry Policy.

## Uncertainty

Whether an order paid wholly in points still needs a payment authorization has not been thought through.
