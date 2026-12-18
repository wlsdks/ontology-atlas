---
uid: 222b71f2-29d1-45c1-b1f4-d293e8a998fd
slug: capabilities/exchange-request
kind: capability
title: Exchange Request
display_ko: 교환 접수
display_en: Exchange Request
description: "Ties a return pickup and a re-shipment into one case, so no money moves and the shopper ends up with a different item. If the replacement is out of stock, the exchange cannot stand and should become a return and refund instead."
domain: domains/support
dependencies: [capabilities/return-pickup, capabilities/stock-reservation]
elements: [elements/exchange-record]
---

# Exchange Request

Ties a return pickup and a re-shipment into one case, so no money moves and the shopper ends up with a different item. If the replacement is out of stock, the exchange cannot stand and should become a return and refund instead.

## Includes

- Checking that the replacement is in stock and setting it aside.
- Following both parcels, the one coming back and the one going out.

## Excludes

- A swap for something dearer or cheaper, which takes a return and a new order.
- Sending goods back for money, opened as a Return Request.

## Uncertainty

Whether the replacement may leave before the old item is back is decided on trust, case by case.
