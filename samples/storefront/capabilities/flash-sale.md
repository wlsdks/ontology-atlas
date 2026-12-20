---
uid: dd2ecb07-d8ce-4d90-a3b9-a074c295b0cf
slug: capabilities/flash-sale
kind: capability
title: Flash Sale
display_ko: 타임세일
display_en: Flash Sale
description: "Drops a price for a window short enough that waiting is a real cost, and stops the moment the window or the stock ends. It borrows the base price from price management and the remaining units from stock tracking; what price a pre-sale cart should show is still undecided."
domain: domains/marketing
dependencies: [capabilities/product-pricing, capabilities/stock-tracking]
relates: [capabilities/customer-messaging]
elements: [elements/sale-schedule]
relation_notes: { capabilities/product-pricing: "A flash sale lays its reduced price over the base price from Price Management and returns the item to that price when the window ends.", capabilities/stock-tracking: "A flash sale ends early when the quantity meant for it is gone, and it learns the remaining units from Stock Level Tracking.", capabilities/customer-messaging: "Both are part of marketing's work: the sale makes a reason to buy now, and Customer Messaging carries such reasons to a person." }
---

# Flash Sale

Drops a price for a window short enough that waiting is a real cost, and stops the moment the window or the stock ends. It borrows the base price from price management and the remaining units from stock tracking; what price a pre-sale cart should show is still undecided.

## Includes

- Switching the reduced price on and off at the scheduled minute.
- Ending early when the quantity meant for the sale is gone.

## Excludes

- The price the item returns to, owned by Price Management.
- A themed page that stays up for weeks, made in Campaign Planning.

## Uncertainty

How much a rush in the opening minute slows down the rest of the store has never been measured.
