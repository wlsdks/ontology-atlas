---
uid: 6dc1f627-80e0-4cbc-9ad4-153aa145d7f0
slug: capabilities/product-review
kind: capability
title: Product Reviews
display_ko: 상품 리뷰
display_en: Product Reviews
description: "물건을 실제로 받은 사람만 어땠는지 남길 수 있게 합니다. 다음 손님이 가장 믿는 근거가 바로 이것입니다. 리뷰에 적립금을 주면 적립금을 노린 한 줄 리뷰가 늘고, 나쁜 리뷰를 지우면 나머지 리뷰까지 모두 믿지 않게 됩니다."
domain: domains/catalog
dependencies: [capabilities/order-placement]
relates: [capabilities/loyalty-point]
elements: [elements/review-record]
relation_notes: { capabilities/order-placement: "주문 기록상 상품을 받은 구매자만 리뷰를 쓸 수 있습니다. 그래서 리뷰는 확정된 주문에 기댑니다.", capabilities/loyalty-point: "리뷰에 보상을 주면 적립금이 그 포인트를 쌓아 줍니다. 그런 보상은 포인트만 노린 한 줄 리뷰를 부릅니다." }
---

# 상품 리뷰

물건을 실제로 받은 사람만 어땠는지 남길 수 있게 합니다. 다음 손님이 가장 믿는 근거가 바로 이것입니다. 리뷰에 적립금을 주면 적립금을 노린 한 줄 리뷰가 늘고, 나쁜 리뷰를 지우면 나머지 리뷰까지 모두 믿지 않게 됩니다.

## Includes

- 물건이 도착한 주문이 있는 구매자에게 별점과 글을 받는 일.
- 낮은 별점도 높은 별점만큼 잘 보이게 두는 일.

## Excludes

- 주문 하나에 대해 답이 필요한 불만. 1:1 문의로 보냅니다.
- 리뷰 보상으로 주는 적립금 자체. 준다면 적립금 기능이 쌓습니다.

## Uncertainty

리뷰를 쓴 사람이 그 물건을 반품하면 리뷰를 계속 둘지 아무도 정하지 않았습니다.
