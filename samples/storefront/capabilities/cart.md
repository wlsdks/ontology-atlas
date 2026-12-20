---
uid: b000aa3e-d9da-4e0d-bcc1-644934df42f1
slug: capabilities/cart
kind: capability
title: Shopping Cart
display_ko: 장바구니
display_en: Shopping Cart
description: "Holds what a shopper intends to buy without committing them or the store to anything, and survives the tab being closed. Adding to the cart does not hold stock; that only happens when payment begins, so an item can sell out while it sits here."
domain: domains/order
dependencies: [capabilities/product-detail]
elements: [elements/cart-session]
review_state: confirmed
reviewed_by: dana
reviewed_at: 2026-08-20
reviewed_digest: bdf9e46687f294c3f1a6d9cd893db78d
relation_notes: { capabilities/product-detail: "An item reaches the cart with the option and price chosen on the Product Detail Page, and what that page shows must never disagree with what checkout later charges." }
---

# Shopping Cart

Holds what a shopper intends to buy without committing them or the store to anything, and survives the tab being closed. Adding to the cart does not hold stock; that only happens when payment begins, so an item can sell out while it sits here.

## Includes

- Adding items, changing quantities and options, and taking items out.
- Bringing the same selection back on the next visit.

## Excludes

- Address, coupon and payment method, filled in at Checkout.
- Things liked but not meant for this purchase, kept in the Wishlist.

## Uncertainty

How to merge a guest's cart with the member's older one after login has no agreed rule yet.
