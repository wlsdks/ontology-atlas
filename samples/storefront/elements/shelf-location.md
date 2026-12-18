---
uid: 02d39c42-b9b8-4d34-8d44-7ad7744cb50c
slug: elements/shelf-location
kind: element
title: Shelf Location
display_ko: 보관 위치
display_en: Shelf Location
description: "Where in the warehouse this item physically sits, so picking does not become searching."
domain: domains/inventory
---

# Shelf Location

Where in the warehouse this item physically sits, so picking does not become searching.

Each SKU has one home shelf. Moving the goods without updating this sends every later round to an empty spot.

## Includes

- The aisle, the shelf and the bin where a SKU lives.

## Excludes

- How many units lie there, answered by the stock ledger.

## Uncertainty

Overflow boxes end up wherever there is room, and how many of those spots go unrecorded is not known.
