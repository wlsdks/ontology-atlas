---
uid: 5fca125c-fcb9-4970-aab2-0d966aead07b
slug: elements/payment-transaction
kind: element
title: Payment Transaction Record
display_ko: 결제 거래 기록
display_en: Payment Transaction Record
description: "결제 대행사(PG)가 언제 무엇이라고 답했는지입니다. 승인, 확정, 취소를 쇼핑몰이 직접 적어 둔 사본입니다. 두 장부가 어긋나는 날, 쇼핑몰이 근거로 내밀 수 있는 자기 기록이 이것입니다."
domain: domains/payment
---

# 결제 거래 기록

결제 대행사(PG)가 언제 무엇이라고 답했는지입니다. 승인, 확정, 취소를 쇼핑몰이 직접 적어 둔 사본입니다. 두 장부가 어긋나는 날, 쇼핑몰이 근거로 내밀 수 있는 자기 기록이 이것입니다.

## Includes

- 결제 대행사(PG)의 답, 조회 번호, 금액, 시각.

## Excludes

- 돈을 되돌리기로 한 까닭. 환불 기록이나 취소된 주문에 있습니다.

## Uncertainty

끝내 오지 않은 답은 기록에도 없습니다. 이런 빈틈은 한 달에 한 번 맞춰 볼 때에야 드러납니다.
