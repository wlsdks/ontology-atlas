---
uid: fb15b2d5-ae3c-48f2-8d44-3a885fb085cf
slug: capabilities/product-pricing
kind: capability
title: Price Management
display_ko: 판매가 관리
display_en: Price Management
description: "Sets the list price and the discounted price, and keeps a record of every change so a past order can still be explained. A price is a pairing of product and moment, which is why each order keeps its own frozen copy."
domain: domains/catalog
dependencies: [capabilities/product-registration]
elements: [elements/price-history]
relation_notes: { capabilities/product-registration: "A price is taken up only after a product is registered, because registration leaves price to its own capability." }
---

# Price Management

Sets the list price and the discounted price, and keeps a record of every change so a past order can still be explained. A price is a pairing of product and moment, which is why each order keeps its own frozen copy.

## Includes

- The list price and discounted price of each SKU, with the moment either takes effect.
- Adding a line to the price history at every change.

## Excludes

- Short price cuts with a clock on them, which Flash Sale lays over the base price and lifts again.
- Discounts that depend on who is buying, worked out by Coupon Redemption and Membership Tier.

## Uncertainty

Who may approve a price below what the item cost the store has not been agreed.
