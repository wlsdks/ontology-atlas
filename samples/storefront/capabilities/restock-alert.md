---
uid: 7ca242f1-6b2e-466e-8d2b-b2e5749d3576
slug: capabilities/restock-alert
kind: capability
title: Restock Alert
display_ko: 재입고 알림
display_en: Restock Alert
description: "Remembers who wanted a sold-out item and tells them the moment stock comes back, turning a lost sale into a later one. Alerting more people than there are units manufactures a second disappointment, so alerts go out in request order, in batches whose size is still undecided."
domain: domains/inventory
dependencies: [capabilities/customer-messaging, capabilities/stock-tracking]
elements: [elements/restock-subscription]
relation_notes: { capabilities/customer-messaging: "The alert itself is carried by text or push through Customer Messaging.", capabilities/stock-tracking: "An alert goes out the moment stock comes back, and alerting more people than there are units makes a second disappointment, so it needs the count from Stock Level Tracking." }
---

# Restock Alert

Remembers who wanted a sold-out item and tells them the moment stock comes back, turning a lost sale into a later one. Alerting more people than there are units manufactures a second disappointment, so alerts go out in request order, in batches whose size is still undecided.

## Includes

- Taking a request for one sold-out item and sending one message when it returns.
- Working through the requests from the oldest to the newest.

## Excludes

- Keeping a unit for someone who was told: whoever pays first gets it, as Stock Reservation decides.
- Carrying the message by text or push, left to Customer Messaging.

## Uncertainty

How many people still want the item by the time it returns has not been followed up.
