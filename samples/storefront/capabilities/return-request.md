---
uid: 1481e831-03ab-46ac-8f77-d7cc4e42ef47
slug: capabilities/return-request
kind: capability
title: Return Request
display_ko: 반품 접수
display_en: Return Request
description: "Records that a shopper wants to send something back after it arrived, and starts the collection and refund it implies. The stated reason decides who pays the return shipping, so reasons are chosen by the shopper but verified after the goods arrive."
domain: domains/support
dependencies: [capabilities/order-lookup, capabilities/return-pickup]
relates: [capabilities/exchange-request, capabilities/refund-review]
elements: [elements/return-record]
relation_notes: { capabilities/order-lookup: "A return is taken only for items that already arrived and only while the return window is open, which needs the delivered state and its time that Order Lookup shows.", capabilities/return-pickup: "A return request books the collection, and Return Pickup sends the courier to the shopper's door.", capabilities/exchange-request: "Both start from goods that already arrived and both need a pickup; a return ends in money back, an exchange in a different item.", capabilities/refund-review: "The reason a shopper chooses at the request is verified by Refund Review once the goods arrive." }
---

# Return Request

Records that a shopper wants to send something back after it arrived, and starts the collection and refund it implies. The stated reason decides who pays the return shipping, so reasons are chosen by the shopper but verified after the goods arrive.

## Includes

- Taking down the items and the reason while the return window is still open.
- Booking the collection and handing the case on once the goods are back.

## Excludes

- Swapping for another size or colour, which is an Exchange Request.
- An order that has not shipped, ended by Order Cancellation without any parcel.

## Uncertainty

How often the chosen reason turns out wrong on inspection has not been added up.
