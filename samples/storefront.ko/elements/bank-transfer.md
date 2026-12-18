---
uid: 2a90d185-d775-47c0-811e-3286cf19d4b3
slug: elements/bank-transfer
kind: element
title: Bank Transfer
display_ko: 계좌이체
display_en: Bank Transfer
description: "카드망을 거치지 않고 손님 계좌에서 실시간으로 바로 가져온 돈입니다. 돈이 이미 움직였기 때문에, 환불은 승인을 취소하는 것이 아니라 돈을 실제로 다시 보내는 일입니다."
domain: domains/payment
---

# 계좌이체

카드망을 거치지 않고 손님 계좌에서 실시간으로 바로 가져온 돈입니다. 돈이 이미 움직였기 때문에, 환불은 승인을 취소하는 것이 아니라 돈을 실제로 다시 보내는 일입니다.

## Includes

- 은행, 금액, 돈이 들어온 시각.

## Excludes

- 손님이 나중에 하는 입금. 가상계좌가 필요합니다.

## Uncertainty

은행은 밤에 점검하느라 잠시 멈춥니다. 그 몇 분 동안 실패하는 이체가 얼마나 되는지 살펴보지 않았습니다.
