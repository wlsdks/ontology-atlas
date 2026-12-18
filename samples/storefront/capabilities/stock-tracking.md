---
uid: 6a38a082-73c5-4edb-9750-06dbef8ea04d
slug: capabilities/stock-tracking
kind: capability
title: Stock Level Tracking
display_ko: 재고 수량 관리
display_en: Stock Level Tracking
description: "Answers the one question everything else depends on: how many of this can still be sold right now. Receiving adds, sales and holds subtract, cancellations restore; and periodically counting the real shelf to correct the ledger is part of the job, not an extra."
domain: domains/inventory
elements: [elements/stock-ledger]
---

# Stock Level Tracking

Answers the one question everything else depends on: how many of this can still be sold right now. Receiving adds, sales and holds subtract, cancellations restore; and periodically counting the real shelf to correct the ledger is part of the job, not an extra.

## Includes

- Working out the sellable number from the ledger and the current holds.
- Comparing the shelf with the ledger and booking the difference as an adjustment.

## Excludes

- Claiming units for one particular order, done by Stock Reservation.
- Checking a supplier's delivery at the door, which is Goods Receiving.

## Uncertainty

How often the whole warehouse should be counted is a habit, not a tested interval.
