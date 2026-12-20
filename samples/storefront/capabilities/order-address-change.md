---
uid: 7b04ff83-d51a-4337-b388-1b01b975e642
slug: capabilities/order-address-change
kind: capability
title: Delivery Address Change
display_ko: 배송지 변경
display_en: Delivery Address Change
description: "Changes where a live order is going without touching what was bought or what was paid. It is all about the deadline: possible until the warehouse picks the box, impossible after; the new address is chosen from the address book to keep typos out."
domain: domains/order
dependencies: [capabilities/address-book]
relates: [capabilities/warehouse-picking]
elements: []
relation_notes: { capabilities/address-book: "The new address is chosen from the Address Book to keep typos out, so a change needs the saved places to choose from.", capabilities/warehouse-picking: "Warehouse Picking sets this change's deadline: an address can change until the box is picked and not after." }
---

# Delivery Address Change

Changes where a live order is going without touching what was bought or what was paid. It is all about the deadline: possible until the warehouse picks the box, impossible after; the new address is chosen from the address book to keep typos out.

## Includes

- Swapping the address on an order that has not been picked.
- Refusing the change, and saying why, once picking has begun.

## Excludes

- Tidying up saved places, done in the Address Book.
- Rerouting a parcel on the road, which only the carrier can do.

## Uncertainty

What to do when the new address costs more to reach is open, because this change must leave the payment alone.
