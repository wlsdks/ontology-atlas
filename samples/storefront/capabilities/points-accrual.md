---
uid: 3493ba46-3e32-4b57-8fa5-94218aeb4217
slug: capabilities/points-accrual
kind: capability
title: Points Accrual
display_ko: 적립
display_en: Points Accrual
description: "Decides how many points an order earns and when they become spendable. Still a plan: the accrual moment is undecided, because paying out instantly means clawing points back on returns, while waiting out the return window means three weeks of \"where are my points\"."
domain: domains/loyalty
dependencies: [capabilities/order-placement]
elements: []
relation_notes: { capabilities/order-placement: "Points are earned per order, and the moment they become spendable is still being chosen against the risk that the order is later returned." }
---

# Points Accrual

Decides how many points an order earns and when they become spendable. Still a plan: the accrual moment is undecided, because paying out instantly means clawing points back on returns, while waiting out the return window means three weeks of "where are my points".

## Includes

- The rate per order and the day its points become spendable.
- Which part of the bill earns: items, shipping, or the amount after discounts.

## Excludes

- The credit scheme already running, which is Loyalty Points.
- Using what was earned, planned in Points Redemption.

## Uncertainty

Neither waiting time has been put to shoppers, so which one bothers them less is a guess.
