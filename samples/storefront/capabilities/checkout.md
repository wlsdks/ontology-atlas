---
uid: d6c66098-542f-4781-9199-04d3f0b6119b
slug: capabilities/checkout
kind: capability
title: Checkout
display_ko: 주문서 작성
display_en: Checkout
description: "Turns a cart into a concrete proposal: these items, to this address, with this coupon, paid this way. It is also where most shoppers leave, so every extra question asked here has a price."
domain: domains/order
dependencies: [capabilities/address-book, capabilities/cart, capabilities/coupon-redeem]
elements: [elements/checkout-draft]
relation_notes: { capabilities/address-book: "Checkout offers the default place from the Address Book first, which turns its slowest step into a single tap.", capabilities/cart: "Checkout turns the selection held in the Shopping Cart into a proposal; without the cart there are no items to address, discount or pay for.", capabilities/coupon-redeem: "Checkout adds the discount to the amount to be paid but does not judge whether a coupon is valid; Coupon Redemption tests it against the cart." }
---

# Checkout

Turns a cart into a concrete proposal: these items, to this address, with this coupon, paid this way. It is also where most shoppers leave, so every extra question asked here has a price.

## Includes

- Gathering address, coupon and payment method into one draft.
- Adding items, discounts and shipping up to the amount to be paid.

## Excludes

- Judging whether a coupon is valid, which Coupon Redemption answers.
- Making the order binding; nothing is promised before Order Placement.

## Uncertainty

Only the number of people who leave is counted. Which question drove them away is not known.
