---
uid: 1a0cb00c-fb28-41c2-8788-32afa5cb8f14
slug: elements/stock-hold
kind: element
title: Stock Hold
display_ko: 재고 홀드
display_en: Stock Hold
description: "A short-lived claim on units for an order in progress; it expires by itself if the order never lands."
domain: domains/inventory
---

# Stock Hold

A short-lived claim on units for an order in progress; it expires by itself if the order never lands.

It lowers the number that can be sold while the goods stay on their shelf.

## Includes

- The order in progress, the SKU, the quantity, and the moment it lapses.

## Excludes

- The lasting decrease after a sale, written in the stock ledger.

## Uncertainty

How many of them lapse while the shopper is still typing a card number has not been counted.
