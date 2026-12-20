---
uid: 3412a821-f1bc-45a4-b2ea-087f08714ada
slug: capabilities/referral
kind: capability
title: Referral Programme
display_ko: 친구 추천
display_en: Referral Programme
description: "Pays an existing customer for bringing a new one, through coupons issued to both sides, which makes acquisition cost visible per person. Its classic failure is self-referral, and when to pay out, at sign-up or after first purchase, is a real trade-off."
domain: domains/marketing
dependencies: [capabilities/coupon-issue]
elements: [elements/referral-code]
relation_notes: { capabilities/coupon-issue: "A referral pays both sides through coupons, and the coupons are issued to them by Coupon Issuing once the condition is met." }
---

# Referral Programme

Pays an existing customer for bringing a new one, through coupons issued to both sides, which makes acquisition cost visible per person. Its classic failure is self-referral, and when to pay out, at sign-up or after first purchase, is a real trade-off.

## Includes

- Giving each member a code and linking the newcomer who uses it.
- Sending a coupon to both once the condition is met.

## Excludes

- Welcome offers for people who came on their own, left to Coupon Issuing.
- Rewards for the member's own repeat purchases, paid as Loyalty Points.

## Uncertainty

Two people at one address look like self-referral, and how to tell a family from a cheat is unclear.
