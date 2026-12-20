---
uid: a44e7a45-a7dc-4568-a732-dd5fc1e0c84f
slug: elements/waybill
kind: element
title: Waybill
display_ko: 운송장
display_en: Waybill
description: "The number that follows the parcel through the carrier's network and back into the store's screens. The order number is the store's name for the shipment; the waybill is its name in the carrier's world."
domain: domains/fulfillment
relates: [elements/delivery-status-log]
relation_notes: { elements/delivery-status-log: "Both follow the same parcel: the waybill names it in the carrier's world, and the delivery status log lists the scans made along the way." }
---

# Waybill

The number that follows the parcel through the carrier's network and back into the store's screens. The order number is the store's name for the shipment; the waybill is its name in the carrier's world.

## Includes

- One number, the carrier that issued it, and the box it was stuck on.

## Excludes

- The scans made along the way, listed in the delivery status log.

## Uncertainty

An order split into two boxes gets two numbers, and how to show both without confusing people is undecided.
