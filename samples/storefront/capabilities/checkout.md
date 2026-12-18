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
