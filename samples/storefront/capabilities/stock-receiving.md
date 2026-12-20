---
uid: b9b41e37-7feb-45ea-b34d-79703e28857b
slug: capabilities/stock-receiving
kind: capability
title: Goods Receiving
display_ko: 입고 처리
display_en: Goods Receiving
description: "Counts what physically arrived from a supplier and books it, per sellable unit, against what was ordered, so stock reflects the shelf and not the plan. Booking the ordered quantity without counting creates ghost stock that returns weeks later as unshippable orders."
domain: domains/inventory
dependencies: [capabilities/product-option]
elements: [elements/purchase-order]
relation_notes: { capabilities/product-option: "Receiving books what arrived per sellable unit, and those units are the SKUs Product Options & SKUs defines." }
---

# Goods Receiving

Counts what physically arrived from a supplier and books it, per sellable unit, against what was ordered, so stock reflects the shelf and not the plan. Booking the ordered quantity without counting creates ghost stock that returns weeks later as unshippable orders.

## Includes

- Counting a delivery against its purchase order and booking the counted number.
- Noting shortages, extras and damage, ready for a claim.

## Excludes

- Goods sent back by shoppers, which come in through Return Pickup.
- Choosing the shelf route for outgoing goods, planned in Warehouse Picking.

## Uncertainty

Counting only a sample of a large delivery would be faster; how many mistakes would slip through is not known.
