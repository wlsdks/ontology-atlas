---
uid: 136f0b27-488a-41c4-8bac-49705a81ce19
slug: elements/coupon-wallet
kind: element
title: Coupon Wallet
display_ko: 보유 쿠폰함
display_en: Coupon Wallet
description: "The coupons one person currently holds, each already used or still spendable. The policy says what a coupon is; the wallet says who holds how many, in what state."
domain: domains/marketing
dependencies: [elements/coupon-policy]
relation_notes: { elements/coupon-policy: "The wallet says who holds how many coupons in what state; what each coupon is worth and when it may be used comes from its policy." }
---

# Coupon Wallet

The coupons one person currently holds, each already used or still spendable. The policy says what a coupon is; the wallet says who holds how many, in what state.

## Includes

- Each coupon a person has, its state, and the order it was spent on.

## Excludes

- Points, which are kept in a ledger of their own.

## Uncertainty

How early to remind someone about a coupon that is running out has not been tested.
