---
uid: 944e3369-f678-439f-9db7-0486bdc9abd0
slug: capabilities/customer-messaging
kind: capability
title: Customer Messaging
display_ko: 고객 메시지 발송
display_en: Customer Messaging
description: "문장 하나를 사람의 손까지 실제로 전합니다. 카카오 알림톡, SMS, 이메일, 앱 푸시 가운데 골라서 보내고, 하나가 실패하면 다음 채널로 넘어갑니다. 무슨 말을 할지는 절대 정하지 않습니다. 메시지를 쓰는 기능들이 전달만 여기에 맡깁니다."
domain: domains/marketing
elements: [elements/email-sender, elements/kakao-alimtalk, elements/push-sender, elements/sms-gateway]
---

# 고객 메시지 발송

문장 하나를 사람의 손까지 실제로 전합니다. 카카오 알림톡, SMS, 이메일, 앱 푸시 가운데 골라서 보내고, 하나가 실패하면 다음 채널로 넘어갑니다. 무슨 말을 할지는 절대 정하지 않습니다. 메시지를 쓰는 기능들이 전달만 여기에 맡깁니다.

## Includes

- 알맞은 채널로 메시지를 보내고, 안 되면 다음 채널로 보내는 일.
- 동의하지 않은 사람에게 광고가 가지 않게 막는 일.

## Excludes

- 메시지 문구를 쓰는 일. 할 말이 있는 기능이 씁니다.
- 알릴 만한 주문 변화를 고르는 일. 주문 상태 알림이 골라서 넘겨줍니다.

## Uncertainty

보냈다고 해서 읽은 것은 아닙니다. 그 차이를 알려 주는 채널은 일부뿐입니다.
