---
uid: 944e3369-f678-439f-9db7-0486bdc9abd0
slug: capabilities/customer-messaging
kind: capability
title: Customer Messaging
display_ko: 고객 메시지 발송
display_en: Customer Messaging
description: "Actually delivers one sentence to a person's hand, choosing among KakaoTalk notification, SMS, email, and app push, and falling through to the next channel when one fails. It never decides what to say; the features that write the message only hand it over for delivery."
domain: domains/marketing
elements: [elements/email-sender, elements/kakao-alimtalk, elements/push-sender, elements/sms-gateway]
---

# Customer Messaging

Actually delivers one sentence to a person's hand, choosing among KakaoTalk notification, SMS, email, and app push, and falling through to the next channel when one fails. It never decides what to say; the features that write the message only hand it over for delivery.

## Includes

- Sending one message through the channel that fits, then the next one if it fails.
- Keeping advertising away from people who did not agree to it.

## Excludes

- Wording the message, up to the capability that has something to say.
- Picking the order changes worth reporting, which Order Status Notification does.

## Uncertainty

"Sent" does not mean "read", and only some channels report the difference.
