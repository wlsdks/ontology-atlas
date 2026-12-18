---
uid: 7b7a99b3-f6fb-4215-a702-f4c3de3625ce
slug: elements/supplier-lead-time
kind: element
title: Supplier Lead Time
display_ko: 입고 소요일
display_en: Supplier Lead Time
description: "How many days this supplier has actually taken, not how many they promised."
domain: domains/inventory
---

# Supplier Lead Time

How many days this supplier has actually taken, not how many they promised.

The days run from sending the purchase order to counting the goods in, so a quick dispatch cannot hide a slow truck.

## Includes

- The days each past order took, per supplier.

## Excludes

- The date the supplier promised, written on the purchase order.

## Uncertainty

A supplier used only once or twice gives too few orders for the figure to mean much.
