---
uid: 399a8caa-c878-4fa3-bfc5-f8dbb2c14db4
slug: capabilities/product-detail
kind: capability
title: Product Detail Page
display_ko: 상품 상세
display_en: Product Detail Page
description: "The one page where price, options, stock, and reviews meet, and where the decision to buy is actually made. Its single discipline: what this page shows and what checkout charges must never disagree."
domain: domains/catalog
dependencies: [capabilities/product-option, capabilities/product-pricing, capabilities/stock-tracking]
elements: []
relation_notes: { capabilities/product-option: "The page switches the price and stock shown when the shopper picks another colour or size, which are the variants Product Options & SKUs defines.", capabilities/product-pricing: "The price on the page is repeated from Price Management, and it must never disagree with what checkout charges.", capabilities/stock-tracking: "The remaining stock shown on the page is the sellable number Stock Level Tracking works out." }
---

# Product Detail Page

The one page where price, options, stock, and reviews meet, and where the decision to buy is actually made. Its single discipline: what this page shows and what checkout charges must never disagree.

## Includes

- Bringing one product's price, options, remaining stock, photos and reviews onto a single page.
- Switching the price and stock shown when the shopper picks another colour or size.

## Excludes

- Setting the price or counting the units: Price Management and Stock Level Tracking own the figures repeated here.
- Keeping the chosen item until payment, which the Shopping Cart does.

## Uncertainty

A price can change while the page stays open, and how quickly an open page should notice is not settled.
