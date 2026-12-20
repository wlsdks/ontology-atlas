---
uid: b57e68c5-76fb-4c7f-9977-4eb2259d3729
slug: domains/loyalty
kind: domain
title: Loyalty
display_ko: 적립·멤버십
display_en: Loyalty
description: "Why a shopper comes back: points they have earned, a tier they do not want to lose, and rewards they are saving toward."
capabilities: [capabilities/expiry-policy, capabilities/points-accrual, capabilities/points-redemption, capabilities/reward-catalog, capabilities/tier-evaluation]
elements: [elements/point-balance]
relates: [domains/customer, domains/order]
relation_notes: { domains/customer: "Both reach the same member: Loyalty plans how a tier is calculated, while what a tier gives its member in the store is shown by Customers.", domains/order: "Points and tiers grow out of orders, since Orders generates points when an order changes state." }
---

# Loyalty

Why a shopper comes back: points they have earned, a tier they do not want to lose, and rewards they are saving toward.

Only the balance is built. Earning, spending, expiry, rewards and tier evaluation are written here as plans, under one rule: a point is a promise to a shopper, so its terms are fixed before the first one is given.

## Includes

- How points would be earned, spent and run out, and the balance a shopper sees.
- Rewards to save for, and the calculation behind a tier.

## Excludes

- The credit paid on purchases today, which Marketing & Promotions runs as Loyalty Points.
- What a tier gives its member in the store, shown by Customers.

## Uncertainty

Whether today's points should move here from marketing or stay split between the two has not been decided.
