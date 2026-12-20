---
uid: 6dc1f627-80e0-4cbc-9ad4-153aa145d7f0
slug: capabilities/product-review
kind: capability
title: Product Reviews
display_ko: 상품 리뷰
display_en: Product Reviews
description: "Lets only people who actually received the item say what it was like, which is the evidence future shoppers trust most. Rewarding reviews with points invites one-line reviews written for the points, and deleting bad reviews poisons trust in all the rest."
domain: domains/catalog
dependencies: [capabilities/order-placement]
relates: [capabilities/loyalty-point]
elements: [elements/review-record]
relation_notes: { capabilities/order-placement: "Only a buyer whose order shows the item arrived may review it, so a review rests on a placed order.", capabilities/loyalty-point: "If reviews are rewarded, Loyalty Points would credit the points, and that reward invites one-line reviews written for the points." }
---

# Product Reviews

Lets only people who actually received the item say what it was like, which is the evidence future shoppers trust most. Rewarding reviews with points invites one-line reviews written for the points, and deleting bad reviews poisons trust in all the rest.

## Includes

- Taking a rating and a few words from a buyer whose order shows the item arrived.
- Keeping low ratings as visible as high ones.

## Excludes

- Complaints that need an answer about one order, which go to Customer Inquiry.
- The points themselves if a review is rewarded; Loyalty Points would credit them.

## Uncertainty

Nobody has decided whether a review stays up after its writer returned the item.
