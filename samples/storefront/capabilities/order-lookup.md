---
uid: 047b1fed-ce05-49b1-8978-e30742bc3d03
slug: capabilities/order-lookup
kind: capability
title: Order Lookup
display_ko: 주문 조회
display_en: Order Lookup
description: "Shows a shopper where their order stands, from acceptance to delivery, without them having to ask a person. The better this page is, the fewer inquiries arrive; and guests must be able to use it with just an order number and a contact."
domain: domains/order
dependencies: [capabilities/shipment-tracking]
elements: [elements/order-status-log]
relation_notes: { capabilities/shipment-tracking: "Order Lookup shows each state with its time, but working out where the parcel is comes from Shipment Tracking." }
---

# Order Lookup

Shows a shopper where their order stands, from acceptance to delivery, without them having to ask a person. The better this page is, the fewer inquiries arrive; and guests must be able to use it with just an order number and a contact.

## Includes

- Showing an order's items, the amount paid, and each state with its time.
- Letting a guest in with the order number and a contact.

## Excludes

- Working out where the parcel is, supplied by Shipment Tracking.
- Speaking up unasked, the role of Order Status Notification.

## Uncertainty

That this page reduces inquiries is assumed; the two numbers have never been compared.
