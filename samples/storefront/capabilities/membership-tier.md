---
uid: c4b5557d-fb71-4a66-8b01-7d6c66614d02
slug: capabilities/membership-tier
kind: capability
title: Membership Tier
display_ko: 회원 등급
display_en: Membership Tier
description: "Grades a customer by what they have actually spent over a period, and the grade really changes the prices and perks they see. Spend must be counted net of cancellations and refunds, or the tier can be gamed by buying and returning."
domain: domains/customer
dependencies: [capabilities/order-placement]
relates: [capabilities/loyalty-point]
elements: [elements/tier-rule]
relation_notes: { capabilities/order-placement: "A grade is counted from what a customer has actually spent, which means the orders placed, net of cancellations and refunds.", capabilities/loyalty-point: "Both reward a customer's spending in different forms: the tier as a grade with its prices and perks, Loyalty Points as credit earned on each purchase." }
---

# Membership Tier

Grades a customer by what they have actually spent over a period, and the grade really changes the prices and perks they see. Spend must be counted net of cancellations and refunds, or the tier can be gamed by buying and returning.

## Includes

- Showing members their grade, what it gives them, and what the next one takes.
- Applying the grade's prices and perks while they shop.

## Excludes

- Credit earned on each purchase, which Loyalty Points pays.
- The planned calculation from purchase history, drafted separately as Tier Evaluation.

## Uncertainty

Whether a member about to drop a grade should be warned first is an open choice.
