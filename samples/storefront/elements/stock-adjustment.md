---
uid: 44c5dd53-9ce4-4887-bed6-a075ff6e1864
slug: elements/stock-adjustment
kind: element
title: Stock Adjustment
display_ko: 재고 조정
display_en: Stock Adjustment
description: "A signed correction with a reason attached, so the ledger never changes silently."
domain: domains/inventory
---

# Stock Adjustment

A signed correction with a reason attached, so the ledger never changes silently.

It names what prompted it, a shelf count or a broken lamp, so anyone can ask later why the number moved.

## Includes

- The SKU, the amount up or down, the reason, and who entered it.

## Excludes

- Ordinary sales and deliveries, which reach the stock ledger without a correction.

## Uncertainty

Small losses are often booked as "other", so their true cause stays unknown.
