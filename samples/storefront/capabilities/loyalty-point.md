---
uid: 4f1e5f2c-be53-4964-a739-569801cd3d56
slug: capabilities/loyalty-point
kind: capability
title: Loyalty Points
display_ko: 적립금
display_en: Loyalty Points
description: "Gives back a fraction of what was spent as credit that only works inside this store, which makes it a discount that invites the next purchase; that is why it lives in marketing. The hard part is clawing points back when an order is cancelled after they were already spent."
domain: domains/marketing
dependencies: [capabilities/order-placement]
elements: [elements/point-ledger]
relation_notes: { capabilities/order-placement: "Points are credited after a purchase, and the purchase becomes real at Order Placement; when that order is cancelled, the points are taken back." }
---

# Loyalty Points

Gives back a fraction of what was spent as credit that only works inside this store, which makes it a discount that invites the next purchase; that is why it lives in marketing. The hard part is clawing points back when an order is cancelled after they were already spent.

## Includes

- Crediting points after a purchase and writing each change into the point ledger.
- Taking points back when the order behind them is cancelled.

## Excludes

- Warning that points are about to disappear, a question for Expiry Policy.
- Grades based on spending, which Membership Tier gives.

## Uncertainty

Whether a balance may drop below zero when spent points have to come back is not decided.
