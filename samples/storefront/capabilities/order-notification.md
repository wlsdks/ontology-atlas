---
uid: dc4ceb54-20d6-4a40-9252-bc607290b96e
slug: capabilities/order-notification
kind: capability
title: Order Status Notification
display_ko: 주문 상태 알림
display_en: Order Status Notification
description: "Tells the shopper each time their order changes state, so they never need to keep checking. Deciding which changes are worth announcing is this capability's job, the actual delivery belongs to customer messaging, and announcing everything teaches people to mute you."
domain: domains/order
dependencies: [capabilities/customer-messaging]
elements: []
relation_notes: { capabilities/customer-messaging: "This capability picks the changes worth a message and writes the text; the actual delivery belongs to Customer Messaging." }
---

# Order Status Notification

Tells the shopper each time their order changes state, so they never need to keep checking. Deciding which changes are worth announcing is this capability's job, the actual delivery belongs to customer messaging, and announcing everything teaches people to mute you.

## Includes

- Picking the changes worth a message, such as confirmed, shipped and delivered.
- Writing the short text that goes with each one.

## Excludes

- Choosing between text, email and push, which Customer Messaging does.
- News about sales, announced by Campaign Planning.

## Uncertainty

Whether a delay deserves a message of its own, before anyone complains, has not been decided.
