---
uid: bbc38ee5-271e-4396-bd1d-769abdc570c4
slug: elements/card-payment
kind: element
title: Card Payment
display_ko: 카드 결제
display_en: Card Payment
description: "신용카드나 체크카드로 받은 승인입니다. 확정은 나중에 되고, 그 전까지는 되돌릴 수 있습니다. 바로 되는 환불과 그렇지 않은 환불이 있는 것은 이 기간 때문입니다."
domain: domains/payment
---

# 카드 결제

신용카드나 체크카드로 받은 승인입니다. 확정은 나중에 되고, 그 전까지는 되돌릴 수 있습니다. 바로 되는 환불과 그렇지 않은 환불이 있는 것은 이 기간 때문입니다.

## Includes

- 승인번호, 잡아 둔 금액, 고른 개월 수, 확정됐는지 여부.

## Excludes

- 전체 카드 번호. 결제 대행사(PG)만 갖고 있습니다.

## Uncertainty

해외 카드 중 어떤 것이 일부만 되돌리는 것을 받아 주는지 시험해 보지 않았습니다.
