---
uid: f2630d86-4986-4320-b072-22a538c035cd
slug: capabilities/campaign-planning
kind: capability
title: Campaign Planning
display_ko: 기획전
display_en: Campaign Planning
description: "Assembles a themed selection with its own page and its own story, rather than discounting items one by one. It draws products from the category tree and announces the opening through customer messaging, so its typical failure is timing, not selection."
domain: domains/marketing
dependencies: [capabilities/customer-messaging, capabilities/product-category]
elements: [elements/campaign-page]
relation_notes: { capabilities/customer-messaging: "A campaign announces its opening through Customer Messaging, and its typical failure is timing: the announcement must wait until the page is ready.", capabilities/product-category: "A campaign draws its products from the category tree that Category Management keeps, while leaving the tree itself as it is." }
---

# Campaign Planning

Assembles a themed selection with its own page and its own story, rather than discounting items one by one. It draws products from the category tree and announces the opening through customer messaging, so its typical failure is timing, not selection.

## Includes

- Choosing a theme, its products, its page, and its opening and closing dates.
- Holding the announcement until the page is ready.

## Excludes

- A price cut lasting hours, which is a Flash Sale.
- Moving products around the category tree, which Category Management leaves as it is.

## Uncertainty

How far ahead a seasonal theme has to start is learned again every season.
