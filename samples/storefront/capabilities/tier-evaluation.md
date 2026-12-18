---
uid: a57188c8-0f4c-493b-9312-09ab8de715c9
slug: capabilities/tier-evaluation
kind: capability
title: Tier Evaluation
display_ko: 등급 산정
display_en: Tier Evaluation
description: "Works out which tier a shopper belongs to from what they have bought over a window."
domain: domains/loyalty
elements: []
---

# Tier Evaluation

Works out which tier a shopper belongs to from what they have bought over a window.

Cancelled and refunded amounts are left out, so members can reach the same answer by adding up their own orders. This capability does the sum; the thresholds and the window come from the tier rule.

## Includes

- Adding up confirmed purchases in the window and naming the tier they reach.
- Doing the sum again when a refund lowers the total.

## Excludes

- Changing the thresholds, written down in the tier rule.
- Showing the tier and giving its perks, done by Membership Tier.

## Uncertainty

Recalculating nightly is fairer and monthly is calmer for members; which one to take is open.
