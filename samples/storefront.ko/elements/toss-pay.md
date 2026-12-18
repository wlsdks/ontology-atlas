---
uid: 88185a5b-4287-4623-b658-9ec1bd79dbe6
slug: elements/toss-pay
kind: element
title: TossPay Integration
display_ko: 토스페이 연동
display_en: TossPay Integration
description: "토스페이와 연결하는 연동입니다. 승인 화면도, 계약도, 정산 주기도 따로 있습니다. 그 차이는 정산을 맞추는 날 간편결제마다 하나씩 드러납니다."
domain: domains/payment
---

# 토스페이 연동

토스페이와 연결하는 연동입니다. 승인 화면도, 계약도, 정산 주기도 따로 있습니다. 그 차이는 정산을 맞추는 날 간편결제마다 하나씩 드러납니다.

## Includes

- 승인을 요청하고, 그 뒤에 오는 정산 내역을 받아 읽는 일.

## Excludes

- 승인한 금액을 언제 확정하는지에 대한 공통 규칙. 결제 승인에 있습니다.

## Uncertainty

이쪽의 정산 내역과 쇼핑몰 기록이 같은 날에 마감되는지 아직 확인해야 합니다.
