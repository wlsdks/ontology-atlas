---
uid: 0a8baeac-6e84-46cc-9c00-e9f53c720c7a
slug: capabilities/product-category
kind: capability
title: Category Management
display_ko: 카테고리 관리
display_en: Category Management
description: "Maintains the tree a shopper browses down, like clothing to outerwear to coats, and decides where each product hangs. A branch must never be deleted before its products are re-hung, or they silently disappear from browsing."
domain: domains/catalog
elements: [elements/category-tree]
---

# Category Management

Maintains the tree a shopper browses down, like clothing to outerwear to coats, and decides where each product hangs. A branch must never be deleted before its products are re-hung, or they silently disappear from browsing.

## Includes

- Adding, renaming, moving and ordering the branches of the tree.
- Re-hanging a branch's products elsewhere before that branch goes away.

## Excludes

- Finding a product by typed words, which is Product Search.
- Themed selections that open and close on a date; Campaign Planning builds those outside the tree.

## Uncertainty

Each product hangs in one place. Whether something like a rain cape should be reachable from two branches is undecided.
