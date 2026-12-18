---
uid: a2d67b4a-7c02-49bb-8d52-8b632b76926f
slug: elements/delivery-status-log
kind: element
title: Delivery Status Log
display_ko: 배송 상태 이력
display_en: Delivery Status Log
description: "Each carrier scan, translated into the handful of states the store is willing to show a shopper. If the translation is wrong, the parcel travels fine while the screen tells a lie."
domain: domains/fulfillment
---

# Delivery Status Log

Each carrier scan, translated into the handful of states the store is willing to show a shopper. If the translation is wrong, the parcel travels fine while the screen tells a lie.

## Includes

- The store's word for the state, the carrier's original code, and the time of the scan.

## Excludes

- The stages of the order as a whole, kept in the order status log.

## Uncertainty

What to write when a code is missing from the translation table has no agreed answer.
