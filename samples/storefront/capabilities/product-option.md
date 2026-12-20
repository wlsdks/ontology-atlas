---
uid: 6a94f2b8-3e78-44c0-af14-c04f9d008244
slug: capabilities/product-option
kind: capability
title: Product Options & SKUs
display_ko: 상품 옵션
display_en: Product Options & SKUs
description: "Splits one registered product into the variants that are actually stocked and sold separately, like black in size L. How these units are cut becomes the foundation the whole inventory area stands on."
domain: domains/catalog
dependencies: [capabilities/product-registration]
elements: [elements/sku]
relation_notes: { capabilities/product-registration: "Options split a product that Product Registration already created, and the name, copy and photos all variants share stay there." }
---

# Product Options & SKUs

Splits one registered product into the variants that are actually stocked and sold separately, like black in size L. How these units are cut becomes the foundation the whole inventory area stands on.

## Includes

- Listing the choices a product offers, such as colour and size, and which combinations are really made.
- Giving every combination its own SKU, the unit that carries a price and a stock count.

## Excludes

- Name, copy and photos shared by all variants, written in Product Registration.
- Counting the units of each variant, done in Stock Level Tracking.

## Uncertainty

What should happen to a size the supplier stops making, while old orders still mention it, is an open matter.
