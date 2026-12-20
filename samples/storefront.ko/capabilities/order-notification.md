---
uid: dc4ceb54-20d6-4a40-9252-bc607290b96e
slug: capabilities/order-notification
kind: capability
title: Order Status Notification
display_ko: 주문 상태 알림
display_en: Order Status Notification
description: "주문 상태가 바뀔 때마다 손님에게 알려서, 손님이 계속 확인하지 않아도 되게 합니다. 어떤 변화를 알릴지 정하는 것이 이 기능의 일이고, 실제로 보내는 일은 고객 메시지 발송이 맡습니다. 모든 것을 알리면 손님은 알림을 꺼 버립니다."
domain: domains/order
dependencies: [capabilities/customer-messaging]
elements: []
relation_notes: { capabilities/customer-messaging: "이 기능은 알릴 만한 변화를 고르고 문구를 씁니다. 실제로 전하는 일은 고객 메시지 발송이 합니다." }
---

# 주문 상태 알림

주문 상태가 바뀔 때마다 손님에게 알려서, 손님이 계속 확인하지 않아도 되게 합니다. 어떤 변화를 알릴지 정하는 것이 이 기능의 일이고, 실제로 보내는 일은 고객 메시지 발송이 맡습니다. 모든 것을 알리면 손님은 알림을 꺼 버립니다.

## Includes

- 확정, 발송, 배송 완료처럼 알릴 만한 변화를 고르는 일.
- 변화마다 함께 나갈 짧은 문구를 쓰는 일.

## Excludes

- 문자, 이메일, 푸시 가운데 고르는 일. 고객 메시지 발송이 맡습니다.
- 할인 행사 소식. 기획전이 알립니다.

## Uncertainty

배송이 늦어질 때 손님이 묻기 전에 먼저 알릴지 정하지 않았습니다.
