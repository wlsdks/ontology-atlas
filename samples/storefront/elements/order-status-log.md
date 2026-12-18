---
uid: f17b6080-a3ce-4d9d-bdfc-fea0c87ab6ef
slug: elements/order-status-log
kind: element
title: Order Status Log
display_ko: 주문 상태 이력
display_en: Order Status Log
description: "Every state the order has been in and when, which is what both the shopper and support actually read. Storing only the current state would leave the most common question, 'when did it ship', unanswerable."
domain: domains/order
---

# Order Status Log

Every state the order has been in and when, which is what both the shopper and support actually read. Storing only the current state would leave the most common question, 'when did it ship', unanswerable.

## Includes

- Each state, its time, and whether a person or the system set it.

## Excludes

- The carrier's scans on the way, kept in the delivery status log.

## Uncertainty

States entered by hand may be late, and nothing shows by how much.
