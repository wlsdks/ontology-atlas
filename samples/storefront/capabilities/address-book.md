---
uid: 12983a69-c21e-426a-92c2-e577b867643b
slug: capabilities/address-book
kind: capability
title: Address Book
display_ko: 배송지 주소록
display_en: Address Book
description: "Remembers the places a shopper ships to, so the slowest step of checkout becomes a single tap. Addresses stored here are only candidates for future orders; an order already placed keeps the copy of the address it was placed with."
domain: domains/customer
elements: [elements/address-record]
---

# Address Book

Remembers the places a shopper ships to, so the slowest step of checkout becomes a single tap. Addresses stored here are only candidates for future orders; an order already placed keeps the copy of the address it was placed with.

## Includes

- Saving, editing and removing places, each with a recipient and phone number.
- Marking one place as the default that Checkout offers first.

## Excludes

- Redirecting an order already placed, handled by Delivery Address Change.
- Extra charges for a remote place, set by Shipping Fee Policy.

## Uncertainty

Saving a friend's address after a gift is handy, but the friend never agreed to it; which side wins is undecided.
