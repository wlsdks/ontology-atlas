---
uid: a00abb55-c7f6-4101-a88f-6b1ccd77f307
slug: capabilities/login
kind: capability
title: Login
display_ko: 로그인
display_en: Login
description: "Proves, for this visit only, that the person at the keyboard owns the identity created at sign-up. It answers who this person is; what they may see is each feature's own decision."
domain: domains/customer
dependencies: [capabilities/signup]
elements: [elements/login-session]
relation_notes: { capabilities/signup: "Login proves that the person at the keyboard owns the identity created at Sign-up; without that account there is nothing to prove." }
---

# Login

Proves, for this visit only, that the person at the keyboard owns the identity created at sign-up. It answers who this person is; what they may see is each feature's own decision.

## Includes

- Checking the member's proof of identity and opening a login session.
- Ending that session on request or when its time runs out.

## Excludes

- Creating the account, which happens once, in Sign-up.
- Guests checking an order by its number and a contact; Order Lookup lets them in without an account.

## Uncertainty

How many failed attempts should lock an account, and for how long, is still being weighed.
