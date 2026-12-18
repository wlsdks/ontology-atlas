---
uid: 3e928544-81c9-48ec-8188-2dadaf6ab62c
slug: capabilities/carrier-integration
kind: capability
title: Carrier Integration
display_ko: 택배사 연동
display_en: Carrier Integration
description: "Hands a packed parcel to CJ Logistics, Hanjin, or Korea Post, and takes back the waybill number and every status update the carrier reports. Translating each carrier's own vocabulary into the store's words is shipment tracking's job, not this one's."
domain: domains/fulfillment
elements: [elements/cj-logistics, elements/hanjin-express, elements/korea-post, elements/waybill]
---

# Carrier Integration

Hands a packed parcel to CJ Logistics, Hanjin, or Korea Post, and takes back the waybill number and every status update the carrier reports. Translating each carrier's own vocabulary into the store's words is shipment tracking's job, not this one's.

## Includes

- Booking a parcel with one of the three carriers and storing its waybill number.
- Receiving each carrier's scans exactly as sent.

## Excludes

- Charging the shopper for delivery, priced by Shipping Fee Policy.
- Getting the box ready, which Warehouse Picking finishes before a booking is made.

## Uncertainty

A carrier can add a status code without telling the store, and how soon anyone here would notice is uncertain.
