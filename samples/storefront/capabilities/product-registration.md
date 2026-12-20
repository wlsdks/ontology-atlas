---
uid: 4937dbb9-9044-447f-a573-461d4ddd5c05
slug: capabilities/product-registration
kind: capability
title: Product Registration
display_ko: 상품 등록
display_en: Product Registration
description: "Creates a sellable product: name, description, photos, and a place in the category tree. Price, options, and stock are each taken up by their own capabilities afterwards, so registration itself stays light."
domain: domains/catalog
dependencies: [capabilities/product-category]
elements: [elements/product-image-store, elements/product-record]
relation_notes: { capabilities/product-category: "Registration chooses the branch of the category tree where the product hangs, so the tree must exist first." }
---

# Product Registration

Creates a sellable product: name, description, photos, and a place in the category tree. Price, options, and stock are each taken up by their own capabilities afterwards, so registration itself stays light.

## Includes

- Writing the product record and uploading the original photos.
- Choosing the branch of the category tree where the product hangs.

## Excludes

- Cutting it into colours and sizes, the next step, in Product Options & SKUs.
- Entering a first quantity; units appear only through Goods Receiving.

## Uncertainty

Two operators can register the same item twice, and no agreed check catches it yet.
