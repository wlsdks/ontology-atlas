---
uid: f17b6080-a3ce-4d9d-bdfc-fea0c87ab6ef
slug: elements/order-status-log
kind: element
title: Order Status Log
display_ko: 주문 상태 이력
display_en: Order Status Log
description: "주문이 거쳐 온 모든 상태와 그 시각이고, 손님과 상담원이 실제로 읽는 것이 이것입니다. 지금 상태만 저장하면 가장 많이 받는 질문인 \"언제 발송됐나요?\"에 답할 수 없습니다."
domain: domains/order
---

# 주문 상태 이력

주문이 거쳐 온 모든 상태와 그 시각이고, 손님과 상담원이 실제로 읽는 것이 이것입니다. 지금 상태만 저장하면 가장 많이 받는 질문인 "언제 발송됐나요?"에 답할 수 없습니다.

## Includes

- 상태마다 그 시각과, 사람이 바꿨는지 시스템이 바꿨는지.

## Excludes

- 배송 중에 택배사가 찍은 스캔. 배송 상태 이력에 따로 쌓입니다.

## Uncertainty

사람이 입력한 상태는 늦게 적혔을 수 있는데, 얼마나 늦었는지 알 방법이 없습니다.
