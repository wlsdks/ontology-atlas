---
uid: 3caa1908-b9ba-42d9-a3e2-6c6c27009e3f
slug: capabilities/inquiry
kind: capability
title: Customer Inquiry
display_ko: 1:1 문의
display_en: Customer Inquiry
description: "Opens a one-to-one thread tied to a specific order or product and keeps it alive until someone answers and closes it. When an answer lands, customer messaging tells the shopper; an unannounced answer is the same as no answer."
domain: domains/support
dependencies: [capabilities/customer-messaging]
relates: [capabilities/faq]
elements: [elements/inquiry-ticket]
relation_notes: { capabilities/customer-messaging: "When an answer lands, Customer Messaging tells the shopper; an unannounced answer is the same as no answer.", capabilities/faq: "Both answer shoppers' questions: the FAQ answers the repeating ones in advance, and an inquiry takes the ones about a specific order or product." }
---

# Customer Inquiry

Opens a one-to-one thread tied to a specific order or product and keeps it alive until someone answers and closes it. When an answer lands, customer messaging tells the shopper; an unannounced answer is the same as no answer.

## Includes

- Opening a ticket with the order or product attached and passing it to someone who can answer.
- Keeping the whole conversation in one place.

## Excludes

- Ruling on a return, an exchange or a refund, each of which has a case of its own.
- Star ratings and opinions for other shoppers, left in Product Reviews.

## Uncertainty

A promised reply time would calm people, but what the team can keep to is not known.
