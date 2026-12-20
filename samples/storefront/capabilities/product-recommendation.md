---
uid: e9f0b080-7840-4f92-94c9-3dc5bb75c516
slug: capabilities/product-recommendation
kind: capability
title: Related Product Recommendation
display_ko: 연관 상품 추천
display_en: Related Product Recommendation
description: "Fills the row of what to look at next using what actually sold and was viewed together, with shared category as the fallback when that record is thin. Whether sold-out items should stay in the row is still an open question."
domain: domains/catalog
dependencies: [capabilities/product-category]
relates: [capabilities/product-review]
elements: [elements/recommendation-rule]
relation_notes: { capabilities/product-category: "When an item is too new to have a sales record, the row falls back to the same category, taken from the tree Category Management keeps.", capabilities/product-review: "Both help a shopper decide on the catalog's pages: recommendations from what was bought together, reviews from what buyers said." }
---

# Related Product Recommendation

Fills the row of what to look at next using what actually sold and was viewed together, with shared category as the fallback when that record is thin. Whether sold-out items should stay in the row is still an open question.

## Includes

- Choosing the products in the row from what was bought and viewed together.
- Turning to the same category when an item is too new to have a record.

## Excludes

- Results for a typed word, which Product Search ranks.
- Selections a person put together around a theme, made in Campaign Planning.

## Uncertainty

How many joint purchases make a record strong enough to trust is a guess for now.
