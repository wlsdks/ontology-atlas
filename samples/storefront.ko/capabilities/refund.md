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
---

# 환불 처리

이미 확정된 돈을 나중에 돌려줍니다. 원래 결제와 같은 금액을 같은 수단으로 돌려줍니다. 원래 경로가 더는 안 되면 확실하고 바로 되는 적립금부터 돌려주고, 돌려줄 수 없는 것은 꾸며 내지 않고 솔직하게 위로 올립니다.

## 부분 환불

환불은 주문의 일부만 다룰 수 있습니다. 남은 상품은 원래 결제 상태를 그대로 갖고,
기록에는 두 금액이 함께 남아서, 나중에 정산할 때 부분 환불과 실패한 전체 환불을
구분할 수 있습니다.
