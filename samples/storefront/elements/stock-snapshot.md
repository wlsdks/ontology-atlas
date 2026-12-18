---
uid: c5e70927-6fa6-4958-b177-71c01cf13094
slug: elements/stock-snapshot
kind: element
title: Stock Snapshot
display_ko: 재고 스냅숏
display_en: Stock Snapshot
description: "The count frozen at a moment, used to answer 'what did we have then' without replaying the ledger."
domain: domains/inventory
---

# Stock Snapshot

The count frozen at a moment, used to answer 'what did we have then' without replaying the ledger.

It is never edited. A later correction goes into the ledger, and the old picture keeps showing what was believed that day.

## Includes

- The quantity of every SKU at one closing time.

## Excludes

- Why a number changed between two pictures, which only the stock ledger explains.

## Uncertainty

How many years back the accounts will need these has yet to be asked.
