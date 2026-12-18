---
uid: 3b09ce05-87a9-4c3d-9bbb-d044d5a6caa2
slug: elements/backorder-queue
kind: element
title: Backorder Queue
display_ko: 입고 대기 줄
display_en: Backorder Queue
description: "Who is waiting for an out-of-stock item, in the order they asked. Unlike a restock subscription, a place in this queue is a claim on incoming units, so the order of the line is a promise."
domain: domains/inventory
---

# Backorder Queue

Who is waiting for an out-of-stock item, in the order they asked. Unlike a restock subscription, a place in this queue is a claim on incoming units, so the order of the line is a promise.

## Includes

- Who is waiting, for how many units, and their place in line.

## Excludes

- People who only want a message, listed as restock subscriptions.

## Uncertainty

What to do when the supplier sends fewer units than the line was promised is not written down.
