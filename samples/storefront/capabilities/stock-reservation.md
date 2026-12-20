---
uid: 03c839c5-318a-4165-939a-94645aba831f
slug: capabilities/stock-reservation
kind: capability
title: Stock Reservation
display_ko: 재고 선점
display_en: Stock Reservation
description: "Holds units for an order that is being paid for, so two shoppers cannot buy the same last item. The whole capability is the question of when to hold: this store holds at payment start and releases automatically after a timeout whose current value is still a guess."
domain: domains/inventory
dependencies: [capabilities/stock-tracking]
elements: [elements/stock-hold]
relation_notes: { capabilities/stock-tracking: "Holds are subtracted from the running total kept by Stock Level Tracking; with a wrong total, two shoppers can still buy the same last item." }
---

# Stock Reservation

Holds units for an order that is being paid for, so two shoppers cannot buy the same last item. The whole capability is the question of when to hold: this store holds at payment start and releases automatically after a timeout whose current value is still a guess.

## Includes

- Placing a hold as payment starts and turning it into a sale once the order is confirmed.
- Letting the units go when the payment fails or takes too long.

## Excludes

- Items sitting in the Shopping Cart, which hold nothing.
- The running total that holds are subtracted from, kept by Stock Level Tracking.

## Uncertainty

Whether an order waiting for a virtual-account deposit deserves a longer hold is unresolved.
