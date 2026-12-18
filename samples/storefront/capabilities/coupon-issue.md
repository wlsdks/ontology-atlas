---
uid: 5825c783-8673-4a3b-b3a5-cbedf6f67c36
slug: capabilities/coupon-issue
kind: capability
title: Coupon Issuing
display_ko: 쿠폰 발급
display_en: Coupon Issuing
description: "Creates a conditional right to a discount, like 10% off a first order over a threshold, and hands it to a specific person or group. Issuing and redeeming stay separate: this side only creates and distributes the right, and coupon redemption decides whether it actually applies to a cart."
domain: domains/marketing
elements: [elements/coupon-policy]
---

# Coupon Issuing

Creates a conditional right to a discount, like 10% off a first order over a threshold, and hands it to a specific person or group. Issuing and redeeming stay separate: this side only creates and distributes the right, and coupon redemption decides whether it actually applies to a cart.

## Includes

- Setting a coupon's value and conditions, and who receives it.
- Limiting how many go out and until when.

## Excludes

- Testing those conditions against a real cart, done in Coupon Redemption.
- Credit earned from past purchases, which is Loyalty Points.

## Uncertainty

How many people hold a coupon they never noticed is not known.
