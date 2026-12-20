---
uid: 9e91f313-a5fa-48d6-b7e9-f86e530d27f9
slug: capabilities/wishlist
kind: capability
title: Wishlist
display_ko: 찜 목록
display_en: Wishlist
description: "Keeps a product in reach without buying it: memory for the shopper, and a demand signal for the store. It promises nothing, and its heavily-wished but unsold items are often a message about price."
domain: domains/customer
relates: [capabilities/restock-alert]
elements: [elements/wishlist-entry]
relation_notes: { capabilities/restock-alert: "Both keep track of a product a shopper wants but is not buying now; telling someone a sold-out item is back needs a request in Restock Alert." }
---

# Wishlist

Keeps a product in reach without buying it: memory for the shopper, and a demand signal for the store. It promises nothing, and its heavily-wished but unsold items are often a message about price.

## Includes

- Adding and removing products, and showing each with its current price and stock.
- Counting how often a product is wished for.

## Excludes

- Telling someone a sold-out item is back; that needs a request in Restock Alert.
- Items chosen for this purchase, which sit in the Shopping Cart.

## Uncertainty

Price is only the first suspect when a much-wished item does not sell; the shoppers have not been asked.
