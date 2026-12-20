---
uid: 3caa1908-b9ba-42d9-a3e2-6c6c27009e3f
slug: capabilities/inquiry
kind: capability
title: Customer Inquiry
display_ko: 1:1 문의
display_en: Customer Inquiry
description: "특정 주문이나 상품에 연결된 일대일 대화를 열고, 누군가 답하고 닫을 때까지 살려 둡니다. 답이 달리면 고객 메시지 발송이 손님에게 알립니다. 알리지 않은 답은 답이 없는 것과 같습니다."
domain: domains/support
dependencies: [capabilities/customer-messaging]
relates: [capabilities/faq]
elements: [elements/inquiry-ticket]
relation_notes: { capabilities/customer-messaging: "답변이 달리면 고객 메시지 발송이 손님에게 알립니다. 알리지 않은 답변은 답변이 없는 것과 같습니다.", capabilities/faq: "둘 다 손님의 질문에 답합니다. 자주 묻는 질문은 반복되는 질문에 미리 답하고, 1:1 문의는 특정 주문이나 상품에 관한 질문을 받습니다." }
---

# 1:1 문의

특정 주문이나 상품에 연결된 일대일 대화를 열고, 누군가 답하고 닫을 때까지 살려 둡니다. 답이 달리면 고객 메시지 발송이 손님에게 알립니다. 알리지 않은 답은 답이 없는 것과 같습니다.

## Includes

- 주문이나 상품을 붙여 문의를 열고, 답할 수 있는 사람에게 넘기는 일.
- 오간 말을 한곳에 모아 두는 일.

## Excludes

- 반품, 교환, 환불을 결정하는 일. 저마다 따로 접수합니다.
- 다른 손님이 볼 별점과 의견. 상품 리뷰에 남깁니다.

## Uncertainty

언제까지 답하겠다고 약속하면 손님이 안심하겠지만, 얼마로 해야 지킬 수 있는지 모릅니다.
