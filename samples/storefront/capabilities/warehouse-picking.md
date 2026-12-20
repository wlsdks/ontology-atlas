---
uid: 1d11c6ef-c486-441e-ae73-2e24681b5c64
slug: capabilities/warehouse-picking
kind: capability
title: Warehouse Picking
display_ko: 출고 지시
display_en: Warehouse Picking
description: "Turns a confirmed order into instructions a person in the warehouse can walk: this shelf, this many, this box. Once the picking list is out the cost of undoing the order jumps, which is why address changes and cancellations use 'before dispatch' as their deadline."
domain: domains/fulfillment
dependencies: [capabilities/stock-tracking]
elements: [elements/picking-list]
relation_notes: { capabilities/stock-tracking: "When a shelf turns out empty during picking, Stock Level Tracking corrects the figures." }
---

# Warehouse Picking

Turns a confirmed order into instructions a person in the warehouse can walk: this shelf, this many, this box. Once the picking list is out the cost of undoing the order jumps, which is why address changes and cancellations use 'before dispatch' as their deadline.

## Includes

- Grouping confirmed orders into one round and arranging the stops by shelf.
- Checking off each item as it goes into its box, then closing the box.

## Excludes

- Calling the courier, which Carrier Integration does with the closed box.
- Correcting the figures when a shelf turns out empty, a job for Stock Level Tracking.

## Uncertainty

How many orders make the best round is still being tried out on the floor.
