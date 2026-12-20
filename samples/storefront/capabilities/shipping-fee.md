---
uid: c2acbad2-dd29-49b0-97f1-ae49875564c7
slug: capabilities/shipping-fee
kind: capability
title: Shipping Fee Policy
display_ko: 배송비 정책
display_en: Shipping Fee Policy
description: "Decides who pays to move the parcel and how much, before the shopper ever sees a total. The free-shipping threshold is as much advertising as logistics, and it comes back to life whenever a partial cancellation drops an order below the line."
domain: domains/fulfillment
relates: [capabilities/coupon-issue]
elements: [elements/shipping-fee-rule]
relation_notes: { capabilities/coupon-issue: "Both decide what the shopper pays for delivery: this policy sets the fee and the free-shipping threshold, while free-shipping coupons are handed out by Coupon Issuing." }
---

# Shipping Fee Policy

Decides who pays to move the parcel and how much, before the shopper ever sees a total. The free-shipping threshold is as much advertising as logistics, and it comes back to life whenever a partial cancellation drops an order below the line.

## Includes

- Applying the free-shipping threshold and the surcharge for remote areas.
- Working the fee out again when an order's amount changes.

## Excludes

- Who pays to send goods back, which follows from the reason given in Return Request.
- Free-shipping coupons, handed out by Coupon Issuing.

## Uncertainty

Whether the present threshold makes shoppers add one more item or simply leave is not known.
