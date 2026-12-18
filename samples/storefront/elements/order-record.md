---
uid: 87d114a4-1e3b-42fa-8ad0-729c522cfb5e
slug: elements/order-record
kind: element
title: Order Record
display_ko: 주문 기록
display_en: Order Record
description: "The confirmed agreement itself. Every later step (shipping, refunding, reviewing) points back at it. It is never deleted; even a cancelled order survives, carrying the fact of its cancellation."
domain: domains/order
---

# Order Record

The confirmed agreement itself. Every later step (shipping, refunding, reviewing) points back at it. It is never deleted; even a cancelled order survives, carrying the fact of its cancellation.

## Includes

- Who ordered, what, where it goes, what was paid, and when it was confirmed.

## Excludes

- The trail of states it went through, written in the order status log.

## Uncertainty

How much of it must be blanked when the member closes the account is agreed only in outline.
