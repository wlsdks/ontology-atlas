---
uid: cb778b9d-9b2a-4411-9241-45fda9019512
slug: capabilities/tax-receipt
kind: capability
title: Tax Receipt Issuing
display_ko: 현금영수증 발행
display_en: Tax Receipt Issuing
description: "현금이나 계좌이체로 결제한 손님이 자기 세금 신고에 쓸 증빙을 발행합니다. 기능이라기보다 법이 정한 의무입니다. 결제를 되돌리면 이미 발행한 영수증도 취소해야 합니다. 그러지 않으면 연말에 장부가 맞지 않습니다."
domain: domains/payment
dependencies: [capabilities/payment-authorize]
elements: []
relation_notes: { capabilities/payment-authorize: "현금영수증은 현금이나 계좌이체 결제 뒤에 발행하고, 그 결제가 되돌려지면 함께 취소해야 합니다. 그래서 뒤에 있는 결제 없이는 성립하지 않습니다." }
---

# 현금영수증 발행

현금이나 계좌이체로 결제한 손님이 자기 세금 신고에 쓸 증빙을 발행합니다. 기능이라기보다 법이 정한 의무입니다. 결제를 되돌리면 이미 발행한 영수증도 취소해야 합니다. 그러지 않으면 연말에 장부가 맞지 않습니다.

## Includes

- 현금성 결제에 대해 손님이 알려 준 번호로 영수증을 발행하는 일.
- 결제를 되돌리면 그 영수증도 취소하는 일.

## Excludes

- 카드 결제. 카드 전표가 이미 증빙이 됩니다.
- 돈 자체를 돌려주는 일. 환불 처리가 맡습니다.

## Uncertainty

부분 환불을 하면 영수증을 고쳐야 하는지 새로 발행해야 하는지, 회계사의 답이 필요합니다.
