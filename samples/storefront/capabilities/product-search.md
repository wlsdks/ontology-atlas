---
uid: 7dbe14e4-e368-441e-b021-e0dcdb88f831
slug: capabilities/product-search
kind: capability
title: Product Search
display_ko: 상품 검색
display_en: Product Search
description: "Finds products by the words a shopper types, not the identifiers the store uses internally. A search that misses is, to the shopper, a store that does not carry the item, so absorbing spacing, typos, and synonyms is most of the work."
domain: domains/catalog
dependencies: [capabilities/product-category]
elements: [elements/search-index]
relation_notes: { capabilities/product-category: "Search matches typed words against categories too and narrows results by category, both drawn from the tree Category Management keeps." }
---

# Product Search

Finds products by the words a shopper types, not the identifiers the store uses internally. A search that misses is, to the shopper, a store that does not carry the item, so absorbing spacing, typos, and synonyms is most of the work.

## Includes

- Matching typed words, spelling slips included, against product names, descriptions and categories.
- Putting the matches in order and narrowing them by category.

## Excludes

- Walking down the tree without typing, which Category Management keeps in shape.
- Suggesting items nobody asked for, the part of Related Product Recommendation.

## Uncertainty

The synonym list grows from searches that found nothing; how much it still lacks has not been counted.
