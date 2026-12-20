---
uid: de610a89-5b71-4426-9d5b-ed6d80b22fb9
slug: capabilities/refund
kind: capability
title: Refund Processing
display_ko: 환불 처리
display_en: Refund Processing
description: "Sends settled money back after the fact, in the amount and to the method the original payment used. When the original path no longer works, points go back first because they are certain and instant, and what cannot be returned is escalated honestly instead of faked."
domain: domains/payment
dependencies: [capabilities/payment-cancel]
elements: [elements/refund-record]
review_state: confirmed
reviewed_by: dana
reviewed_at: 2026-08-20
reviewed_digest: 7cbd27546f035f35ebcb16888c8e27da
relation_notes: { capabilities/payment-cancel: "The store reserves refund for money after settlement and void for before, so amounts that were held but never settled go to Payment Void instead." }
---

# Refund Processing

Sends settled money back after the fact, in the amount and to the method the original payment used. When the original path no longer works, points go back first because they are certain and instant, and what cannot be returned is escalated honestly instead of faked.

## Partial refunds

A refund may cover part of an order. The remaining lines keep their original
payment state, and the record carries both amounts so a later reconciliation can
tell a partial refund from a failed full one.

## Includes

- Returning all or part of a settled payment and writing a refund record.
- Passing a case to a person when no way back to the shopper works.

## Excludes

- Judging whether the money is owed, settled beforehand in Refund Review.
- Amounts that were held but never settled, released by Payment Void.

## Uncertainty

How long a refund to a closed card takes to bounce is unclear, so a second attempt may start late.
