---
uid: 4ccdd883-2646-4197-b6a4-2f0f45487a25
slug: capabilities/wallet-payment
kind: capability
title: One-Tap Wallet Payment
display_ko: 간편결제
display_en: One-Tap Wallet Payment
description: "카카오페이, 네이버페이, 토스처럼 손님이 이미 믿고 쓰는 앱 안에서 결제를 승인합니다. 그래서 주문서에서 카드 번호를 입력하지 않아도 됩니다. 다른 종류의 결제가 아니라 결제 승인의 한 가지 방식이고, 승인하는 장소만 다릅니다."
domain: domains/payment
dependencies: [capabilities/payment-authorize]
elements: [elements/kakao-pay, elements/naver-pay, elements/toss-pay]
relation_notes: { capabilities/payment-authorize: "간편결제는 결제 승인의 한 형태입니다. 승인된 금액을 잡아 두고 정산하는 일은 모든 수단에 공통인 결제 승인이 합니다." }
---

# 간편결제

카카오페이, 네이버페이, 토스처럼 손님이 이미 믿고 쓰는 앱 안에서 결제를 승인합니다. 그래서 주문서에서 카드 번호를 입력하지 않아도 됩니다. 다른 종류의 결제가 아니라 결제 승인의 한 가지 방식이고, 승인하는 장소만 다릅니다.

## Includes

- 간편결제 승인 화면을 열고, 결과를 들고 손님이 돌아오게 하는 일.
- 장애가 난 간편결제의 버튼을 그동안 숨기는 일.

## Excludes

- 승인받은 금액을 잡아 두고 확정하는 일. 모든 결제 방법이 결제 승인에서 함께 씁니다.
- 쇼핑몰 적립금으로 내는 일. 적립금 사용에서 계획하고 있습니다.

## Uncertainty

간편결제 앱으로 갔다가 돌아오지 않는 손님이 있습니다. 마음이 바뀐 것인지 길을 잃은 것인지 알 수 없습니다.
