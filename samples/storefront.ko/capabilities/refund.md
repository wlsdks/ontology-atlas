---
uid: de610a89-5b71-4426-9d5b-ed6d80b22fb9
slug: capabilities/refund
kind: capability
title: Refund Processing
display_ko: 환불 처리
display_en: Refund Processing
description: "이미 확정된 돈을 나중에 돌려줍니다. 원래 결제와 같은 금액을 같은 수단으로 돌려줍니다. 원래 경로가 더는 안 되면 확실하고 바로 되는 적립금부터 돌려주고, 돌려줄 수 없는 것은 꾸며 내지 않고 솔직하게 위로 올립니다."
domain: domains/payment
dependencies: [capabilities/payment-cancel]
elements: [elements/refund-record]
review_state: confirmed
reviewed_by: dana
reviewed_at: 2026-08-20
reviewed_digest: 7cbd27546f035f35ebcb16888c8e27da
relation_notes: { capabilities/payment-cancel: "이 가게는 정산 뒤에는 환불, 정산 전에는 결제 취소라는 말을 씁니다. 그래서 승인만 되고 정산되지 않은 금액은 결제 취소로 넘깁니다." }
---

# 환불 처리

이미 확정된 돈을 나중에 돌려줍니다. 원래 결제와 같은 금액을 같은 수단으로 돌려줍니다. 원래 경로가 더는 안 되면 확실하고 바로 되는 적립금부터 돌려주고, 돌려줄 수 없는 것은 꾸며 내지 않고 솔직하게 위로 올립니다.

## 부분 환불

환불은 주문의 일부만 다룰 수 있습니다. 남은 상품은 원래 결제 상태를 그대로 갖고,
기록에는 두 금액이 함께 남아서, 나중에 정산할 때 부분 환불과 실패한 전체 환불을
구분할 수 있습니다.

## Includes

- 확정된 결제의 전부나 일부를 돌려주고 환불 기록을 쓰는 일.
- 돌려줄 길이 모두 막히면 사람에게 넘기는 일.

## Excludes

- 돌려줘야 할 돈인지 판단하는 일. 환불 심사에서 먼저 끝냅니다.
- 잡아 두기만 하고 확정하지 않은 금액. 결제 취소가 풀어 줍니다.

## Uncertainty

해지된 카드로 보낸 환불이 되돌아오기까지 얼마나 걸리는지 분명하지 않습니다. 그래서 다시 보내는 일이 늦어질 수 있습니다.
