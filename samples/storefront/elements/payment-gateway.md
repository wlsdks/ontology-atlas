---
uid: 17e408fd-a53d-4106-8dc8-77d0608c32f3
slug: elements/payment-gateway
kind: element
title: Payment Gateway
display_ko: 결제 대행사(PG)
display_en: Payment Gateway
description: "The outside company that actually moves money; the store talks to one interface and it talks to the banks. It is also the boundary line for failures: an outage beyond it cannot be fixed from the store's side."
domain: domains/payment
---

# Payment Gateway

The outside company that actually moves money; the store talks to one interface and it talks to the banks. It is also the boundary line for failures: an outage beyond it cannot be fixed from the store's side.

## Includes

- One connection for holding, settling and reversing money with banks and card companies.

## Excludes

- The store's own account of those answers, kept as payment transactions.

## Uncertainty

No second provider has been tried, so how long sales would stop in an outage is not known.
