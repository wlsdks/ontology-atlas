---
uid: 0a89c65f-a592-4203-8670-c04c8ddee961
slug: capabilities/coupon-redeem
kind: capability
title: Coupon Redemption
display_ko: 쿠폰 사용
display_en: Coupon Redemption
description: "Checks a coupon against the cart it is being used on and consumes it once, which is where most of the rules actually bite. The coupon burns at order confirmation, not at selection, so a failed payment must hand it back."
domain: domains/marketing
dependencies: [capabilities/coupon-issue]
elements: [elements/coupon-wallet]
relation_notes: { capabilities/coupon-issue: "Redemption tests a cart against the value and conditions fixed when the coupon was issued; a coupon nobody issued has nothing to test." }
---

# Coupon Redemption

Checks a coupon against the cart it is being used on and consumes it once, which is where most of the rules actually bite. The coupon burns at order confirmation, not at selection, so a failed payment must hand it back.

## Includes

- Testing the minimum amount, the covered products and the expiry date.
- Marking a coupon used at confirmation, and usable again after a failed payment.

## Excludes

- Writing the conditions, fixed earlier in Coupon Issuing.
- Sharing out the discount after one item is dropped, worked out in Partial Cancellation.

## Uncertainty

What happens when two devices use one coupon in the same second has not been tried.
