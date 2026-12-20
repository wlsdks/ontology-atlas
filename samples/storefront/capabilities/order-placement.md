---
uid: defe81dc-dfc4-426d-bd64-3cf587392583
slug: capabilities/order-placement
kind: capability
title: Order Placement
display_ko: 주문 확정
display_en: Order Placement
description: "The moment the store owes the shopper something: an order number is minted and the promise takes effect. It only happens when payment is authorised and stock is held, and it freezes a copy of that moment's price, discount, and address into the order."
domain: domains/order
dependencies: [capabilities/checkout, capabilities/payment-authorize, capabilities/stock-reservation]
elements: [elements/order-line-item, elements/order-number, elements/order-record]
relation_notes: { capabilities/checkout: "Placement freezes the price, discount and address of that moment, and Checkout is where those were gathered into one draft.", capabilities/payment-authorize: "An order is placed only once payment is authorised, and getting the money guaranteed is the part of Payment Authorization.", capabilities/stock-reservation: "An order is placed only once stock is held, so two shoppers cannot be promised the same last item." }
---

# Order Placement

The moment the store owes the shopper something: an order number is minted and the promise takes effect. It only happens when payment is authorised and stock is held, and it freezes a copy of that moment's price, discount, and address into the order.

## Includes

- Minting the order number and writing the order record with its items.
- Asking for a yes from payment and from stock before either counts as done.

## Excludes

- Getting the money guaranteed, the part of Payment Authorization.
- Later changes of address or contents, each a capability of its own.

## Uncertainty

When the provider approves but its answer never arrives, how the store finds out in time is not fully worked out.
