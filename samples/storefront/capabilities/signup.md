---
uid: c43a5015-ac5c-46e5-8c8d-9a9c11c5385d
slug: capabilities/signup
kind: capability
title: Sign-up
display_ko: 회원 가입
display_en: Sign-up
description: "Creates the identity everything else in the store attaches to: orders, addresses, points, coupons. With guest checkout available, signing up is a choice rather than a gate, so the form asks only what it needs now and leaves the rest for later."
domain: domains/customer
relates: [capabilities/coupon-issue]
elements: [elements/customer-account]
relation_notes: { capabilities/coupon-issue: "A new account often gets a welcome coupon, and that coupon is created by Coupon Issuing rather than by Sign-up." }
---

# Sign-up

Creates the identity everything else in the store attaches to: orders, addresses, points, coupons. With guest checkout available, signing up is a choice rather than a gate, so the form asks only what it needs now and leaves the rest for later.

## Includes

- Asking for the few details an account needs, and recording each consent separately.
- Refusing a second account for contact details already in use.

## Excludes

- Proving identity on later visits, the work of Login.
- The welcome coupon, which Coupon Issuing creates.

## Uncertainty

Where people give up on the form has not been measured, so "only what it needs now" is still a judgement.
