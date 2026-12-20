---
uid: 4ccdd883-2646-4197-b6a4-2f0f45487a25
slug: capabilities/wallet-payment
kind: capability
title: One-Tap Wallet Payment
display_ko: 간편결제
display_en: One-Tap Wallet Payment
description: "Authorises a payment inside a wallet app the shopper already trusts, such as KakaoPay, Naver Pay, or Toss, so no card number is typed at checkout. It is one form of payment authorisation, not a different kind of payment; only the place of approval changes."
domain: domains/payment
dependencies: [capabilities/payment-authorize]
elements: [elements/kakao-pay, elements/naver-pay, elements/toss-pay]
relation_notes: { capabilities/payment-authorize: "A wallet payment is one form of payment authorisation, and holding and settling the approved amount is common to all methods in Payment Authorization." }
---

# One-Tap Wallet Payment

Authorises a payment inside a wallet app the shopper already trusts, such as KakaoPay, Naver Pay, or Toss, so no card number is typed at checkout. It is one form of payment authorisation, not a different kind of payment; only the place of approval changes.

## Includes

- Opening the wallet's approval screen and bringing the shopper back with the result.
- Hiding a wallet's button while that wallet is down.

## Excludes

- Holding and settling the approved amount, common to all methods in Payment Authorization.
- Paying with the store's own points, planned in Points Redemption.

## Uncertainty

Some shoppers never come back from the wallet app, and whether they changed their mind or got lost cannot be told.
