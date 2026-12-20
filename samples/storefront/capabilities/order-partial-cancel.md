---
uid: 92d12829-9b6c-4bce-8e03-978ca6462560
slug: capabilities/order-partial-cancel
kind: capability
title: Partial Cancellation
display_ko: 부분 취소
display_en: Partial Cancellation
description: "Drops some items and keeps the rest alive, so only the difference is refunded and the remaining parcel still ships. Full cancellation is easy; the partial case drags shipping fees, coupon thresholds, earned points, and already-picked stock into one recalculation."
domain: domains/order
dependencies: [capabilities/refund, capabilities/stock-tracking]
elements: []
relation_notes: { capabilities/refund: "Only the difference goes back, and sending it to the shopper is done by Refund Processing.", capabilities/stock-tracking: "Dropping items pulls already-picked stock into the recalculation, and Stock Level Tracking is where cancellations restore units." }
---

# Partial Cancellation

Drops some items and keeps the rest alive, so only the difference is refunded and the remaining parcel still ships. Full cancellation is easy; the partial case drags shipping fees, coupon thresholds, earned points, and already-picked stock into one recalculation.

## Includes

- Choosing which items leave the order and what difference goes back.
- Recalculating shipping, discount and points for the items that stay.

## Excludes

- Ending the whole order, the simpler case in Order Cancellation.
- Sending the difference to the shopper, done by Refund Processing.

## Open questions

- [ ] Check whether cancelling one item re-checks the coupon's minimum amount.
